import '@/assets/markdown-preview.css'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { ListTree } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { GitWikiListed, GitWikiPageView } from '../../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { wikiPageWebAddress } from '../../../../../shared/git-sources/wiki-links'
import {
  wikiTitleParts,
  type WikiJump,
  type WikiLinkJump,
  type WikiPageRef,
  type WikiPlace
} from '../wiki-place'
import { WikiDocumentNav, type WikiOutline } from './WikiDocumentNav'
import { WikiMarkdown } from './WikiMarkdown'

export type WikiVisit = { jump?: WikiJump }

function findWikiLink(
  doc: HTMLElement,
  { link, destination, version }: WikiLinkJump,
  current: string
): HTMLElement | undefined {
  const links = Array.from(doc.querySelectorAll<HTMLElement>('[data-wiki-link]')).filter(
    (element) => element.dataset.wikiLink === destination
  )
  return (
    (version === current
      ? links.find((element) => Number(element.dataset.wikiLinkOffset) === link)
      : undefined) ?? links[0]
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
  header
}: {
  target: RuntimeClientTarget
  wiki: GitWikiListed
  page: WikiPageRef
  view: GitWikiPageView
  visit: WikiVisit
  scroll: { top: number }
  onOpen: (place: WikiPlace, jump?: WikiJump) => void
  header: (outlineControl?: React.ReactNode) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const headings = useRef<HTMLElement[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const article = useRef<HTMLElement>(null)
  const lastVisit = useRef<WikiVisit | null>(null)
  const [outline, setOutline] = useState<WikiOutline[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [highlight, setHighlight] = useState<{ element: HTMLElement; ms: number } | null>(null)
  const [popover, setPopover] = useState(false)
  const relations = view.relations ?? []
  const parts = wikiTitleParts(page.title)

  function updateActive(): void {
    const limit = (scroller.current?.getBoundingClientRect().top ?? 0) + 32
    const current = headings.current.findLast(
      (heading) => heading.getBoundingClientRect().top <= limit
    )
    setActive(current?.id ?? null)
  }

  useLayoutEffect(() => {
    headings.current = Array.from(
      article.current?.querySelectorAll<HTMLElement>('h2[id], h3[id]') ?? []
    )
    setOutline(
      headings.current.map((heading) => ({
        id: heading.id,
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
      updateActive()
      return
    }
    if ('link' in jump) {
      const link = findWikiLink(doc, jump, view.version)
      const source = link?.closest<HTMLElement>('p, li, td, th, blockquote, h2, h3, h4, h5, h6')
      if (link) {
        const top = link.getBoundingClientRect().top - container.getBoundingClientRect().top
        container.scrollTop += top - container.clientHeight / 3
        scroll.top = container.scrollTop
        link.focus({ preventScroll: true })
        setHighlight({ element: source ?? link, ms: 5000 })
      } else {
        container.scrollTop = 0
      }
      updateActive()
      return
    }
    const elements = Array.from(doc.querySelectorAll<HTMLElement>('[data-wiki-offset]'))
    const destination =
      'anchor' in jump
        ? Array.from(doc.querySelectorAll<HTMLElement>('[id]')).find(({ id }) => id === jump.anchor)
        : elements.findLast((element) => Number(element.dataset.wikiOffset) <= jump.offset)
    if (destination) {
      const top = destination.getBoundingClientRect().top - container.getBoundingClientRect().top
      container.scrollTop += top - 16
      scroll.top = container.scrollTop
      destination.focus({ preventScroll: true })
      setHighlight({ element: destination, ms: 1800 })
    }
    updateActive()
  }, [scroll, view.text, view.version, visit])

  useLayoutEffect(() => {
    if (!highlight) {
      return
    }
    highlight.element.classList.add('bg-accent', 'outline', 'outline-ring')
    const timer = window.setTimeout(() => setHighlight(null), highlight.ms)
    return () => {
      window.clearTimeout(timer)
      highlight.element.classList.remove('bg-accent', 'outline', 'outline-ring')
    }
  }, [highlight])

  const onJump = (jump: WikiJump): void => {
    setPopover(false)
    onOpen(page, jump)
  }
  const navigation = (
    <WikiDocumentNav
      id={page.id}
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
          <Button variant="outline" size="sm" className="@min-[790px]/reading:hidden">
            <ListTree aria-hidden />
            {t('wiki.outline', 'Contents')}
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
          className="min-w-0 flex-1 overflow-y-auto px-5 py-6 scrollbar-editor @min-[560px]/reading:px-9"
          onScroll={(event) => {
            scroll.top = event.currentTarget.scrollTop
            updateActive()
          }}
        >
          <article
            ref={article}
            className="markdown-body mx-auto max-w-[calc(var(--markdown-reading-measure-em)*1em)] text-sm leading-[1.7] break-words [word-break:keep-all] [&_pre]:border [&_pre]:bg-muted/40 [&_td]:[word-break:normal] [&_tr:nth-child(even)]:bg-muted/40"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {parts.length > 1 ? (
                  <div className="mb-1 text-xs text-muted-foreground">
                    {parts.slice(0, -1).join(' › ')}
                  </div>
                ) : null}
                <h1 data-wiki-offset={0} tabIndex={-1} className="mt-0!">
                  {parts.at(-1)}
                </h1>
              </div>
            </div>
            <WikiMarkdown
              target={target}
              wiki={wiki}
              page={page}
              view={view}
              pageUrl={wikiPageWebAddress(wiki.url, page.path)}
              onOpen={onOpen}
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
