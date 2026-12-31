import '@/assets/markdown-preview.css'
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ListTree } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { GitWikiListed, GitWikiPageView } from '../../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { wikiPageWebAddress } from '../../../../../shared/git-sources/wiki-links'
import { wikiBodyHeading, wikiShownText } from '../../../../../shared/git-sources/wiki-shown-text'
import {
  wikiPageName,
  wikiPageTrail,
  type WikiJump,
  type WikiPageRef,
  type WikiPlace,
  type WikiScroll
} from '../wiki-place'
import { WikiDocumentNav, type WikiOutline } from './WikiDocumentNav'
import { WikiMarkdown } from './WikiMarkdown'

export type WikiVisit = { jump?: WikiJump }

/** The place `#anchor` names; for a mark without text, the block it stands in or before. */
function findWikiAnchor(doc: HTMLElement, anchor: string): HTMLElement | undefined {
  // Gitea puts this before the addresses it makes, and people copy them from there.
  const names = [anchor, anchor.replace(/^user-content-/, '')]
  const marked = Array.from(doc.querySelectorAll<HTMLElement>('[id]'))
  const place = names
    .map((name) => marked.find(({ id }) => id === name))
    .find((element) => element !== undefined)
  if (!place || place.textContent?.trim()) {
    return place
  }
  const block = place.parentElement
  const next = block?.textContent?.trim() ? block : block?.nextElementSibling
  return next instanceof HTMLElement ? next : place
}

/** Kept outside React's state: scrolling draws nothing new. */
function keepScroll(scroll: WikiScroll, top: number): void {
  scroll.top = top
}

function keepHeading(scroll: WikiScroll, offset: number | null): void {
  scroll.heading = offset ?? undefined
}

/** Someone writing elsewhere, as in the chat beside the panel, keeps the focus. */
function isWritingOutside(doc: HTMLElement): boolean {
  const focused = document.activeElement
  return (
    focused instanceof HTMLElement &&
    !doc.closest('[data-wiki-reader]')?.contains(focused) &&
    (focused.isContentEditable || focused.matches('input, textarea'))
  )
}

export function WikiReading({
  target,
  wiki,
  page,
  view,
  visit,
  scroll,
  onOpen,
  onStale,
  header
}: {
  target: RuntimeClientTarget
  wiki: GitWikiListed
  page: WikiPageRef
  view: GitWikiPageView
  visit: WikiVisit
  scroll: WikiScroll
  onOpen: (place: WikiPlace, jump?: WikiJump) => void
  onStale: () => void
  header: (outlineControl?: React.ReactNode) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const headings = useRef<HTMLElement[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const article = useRef<HTMLElement>(null)
  const lastVisit = useRef<WikiVisit | null>(null)
  const [outline, setOutline] = useState<WikiOutline[]>([])
  const [active, setActive] = useState<number | null>(null)
  const [highlight, setHighlight] = useState<HTMLElement | null>(null)
  const [popover, setPopover] = useState(false)
  const relations = view.relations ?? []
  const trail = wikiPageTrail(page)
  const startsWithHeading = useMemo(
    () => wikiBodyHeading(wikiShownText(view.text ?? '')) !== null,
    [view.text]
  )

  function updateActive(spot: WikiScroll): void {
    const limit = (scroller.current?.getBoundingClientRect().top ?? 0) + 32
    const current = headings.current.findLast(
      (heading) => heading.getBoundingClientRect().top <= limit
    )
    const offset = current ? Number(current.dataset.wikiOffset) : null
    keepHeading(spot, offset)
    setActive(offset)
  }

  useLayoutEffect(() => {
    headings.current = Array.from(
      article.current?.querySelectorAll<HTMLElement>(
        'h2[data-wiki-offset], h3[data-wiki-offset]'
      ) ?? []
    )
    setOutline(
      headings.current.map((heading) => ({
        label: heading.textContent ?? '',
        offset: Number(heading.dataset.wikiOffset),
        depth: Number(heading.tagName.slice(1))
      }))
    )
  }, [view.text])

  useLayoutEffect(() => {
    const container = scroller.current
    const doc = article.current
    if (!container || !doc) {
      return
    }
    const next = lastVisit.current !== visit
    lastVisit.current = visit
    const jump = next ? visit.jump : undefined
    if (!jump || 'scrollTop' in jump) {
      container.scrollTop = jump?.scrollTop ?? scroll.top
      updateActive(scroll)
      return
    }
    const elements = Array.from(doc.querySelectorAll<HTMLElement>('[data-wiki-offset]'))
    const destination =
      'anchor' in jump
        ? findWikiAnchor(doc, jump.anchor)
        : elements.findLast((element) => Number(element.dataset.wikiOffset) <= jump.offset)
    if (destination) {
      const top = destination.getBoundingClientRect().top - container.getBoundingClientRect().top
      container.scrollTop += top - 16
      keepScroll(scroll, container.scrollTop)
      if (!isWritingOutside(doc)) {
        destination.focus({ preventScroll: true })
      }
      setHighlight(destination)
    }
    updateActive(scroll)
  }, [scroll, view.text, visit])

  useLayoutEffect(() => {
    if (!highlight) {
      return
    }
    highlight.classList.add('bg-accent', 'outline', 'outline-ring')
    const timer = window.setTimeout(() => setHighlight(null), 1800)
    return () => {
      window.clearTimeout(timer)
      highlight.classList.remove('bg-accent', 'outline', 'outline-ring')
    }
  }, [highlight])

  const onJump = (jump: WikiJump): void => {
    setPopover(false)
    onOpen(page, jump)
  }
  const navigation = (
    <WikiDocumentNav
      wiki={wiki}
      outline={outline}
      active={active}
      relations={relations}
      onJump={onJump}
      onOpen={(place, jump) => {
        setPopover(false)
        onOpen(place, jump)
      }}
    />
  )

  const outlineControl =
    outline.length || relations.length ? (
      <Popover open={popover} onOpenChange={setPopover}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="@min-[790px]/reading:hidden"
            aria-label={t('wiki.outline', 'Contents')}
            title={t('wiki.outline', 'Contents')}
          >
            <ListTree aria-hidden />
            <span className="hidden @min-[320px]/reading:inline">
              {t('wiki.outline', 'Contents')}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64">
          <div className="max-h-[min(60vh,32rem)] overflow-y-auto scrollbar-sleek">
            {navigation}
          </div>
        </PopoverContent>
      </Popover>
    ) : null
  return (
    <>
      {header(outlineControl)}
      <div className="flex min-h-0 flex-1">
        <div
          ref={scroller}
          data-wiki-scroller=""
          className="min-w-0 flex-1 overflow-y-auto px-5 py-6 scrollbar-editor @min-[560px]/reading:px-9"
          onScroll={(event) => {
            keepScroll(scroll, event.currentTarget.scrollTop)
            updateActive(scroll)
          }}
        >
          <article
            ref={article}
            className="markdown-body mx-auto max-w-[calc(var(--markdown-reading-measure-em)*1em)] text-sm leading-[1.7] break-words [word-break:keep-all] [&_pre]:border [&>h1:first-of-type]:mt-0! [&_pre]:bg-muted/40 @min-[560px]/reading:[&_td]:[word-break:normal] [&_tr:nth-child(even)]:bg-muted/40"
          >
            {trail ? <div className="mb-1 text-xs text-muted-foreground">{trail}</div> : null}
            {startsWithHeading ? null : (
              <h1 data-wiki-offset={0} tabIndex={-1} className="mt-0!">
                {wikiPageName(page)}
              </h1>
            )}
            <WikiMarkdown
              target={target}
              wiki={wiki}
              page={page}
              view={view}
              pageUrl={wikiPageWebAddress(wiki, page.path)}
              onOpen={onOpen}
              onStale={onStale}
            />
            {wiki.refreshedAt ? (
              <footer className="mt-10 border-t pt-3 text-xs text-muted-foreground">
                {t('wiki.lastRefresh', 'Last refreshed {{time}}', {
                  time: new Intl.DateTimeFormat(locale, {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                  }).format(new Date(wiki.refreshedAt))
                })}
              </footer>
            ) : null}
          </article>
        </div>
        {outline.length || relations.length ? (
          <aside className="hidden w-52 shrink-0 overflow-y-auto border-l px-3 py-6 scrollbar-sleek @min-[790px]/reading:block">
            {navigation}
          </aside>
        ) : null}
      </div>
    </>
  )
}
