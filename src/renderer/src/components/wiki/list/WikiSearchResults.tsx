import React, { useMemo } from 'react'
import { FileText, Hash } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { GitWikiHit, GitWikiListed } from '../../../../../shared/git-sources/git-wiki'
import {
  findWikiPage,
  wikiPageName,
  wikiPageTrail,
  wikiPlaceKey,
  type WikiJump,
  type WikiPageRef,
  type WikiPlace
} from '../wiki-place'
import type { WikiSearch } from './use-wiki-search'
import { wikiExcerpt } from './wiki-excerpt'
import { wikiSearchMethodText, wikiSearchNeedsSettings } from './wiki-search-method'

const MAX_TITLES = 3
const ROW_CLASS =
  'block w-full rounded-md px-2 py-1.5 text-left outline-none transition-colors hover:bg-worktree-sidebar-accent/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-worktree-sidebar-ring'
const LABEL_CLASS = 'px-2 pt-2 pb-1 text-xs text-muted-foreground'

const folded = (text: string): string => text.normalize('NFC').toLowerCase()

/** Pages whose title holds every word typed so far, the closest title first. */
function titleMatches(wikis: readonly GitWikiListed[], query: string): WikiPageRef[] {
  const words = folded(query).split(/\s+/).filter(Boolean)
  const whole = words.join(' ')
  const rank = (page: WikiPageRef): number => {
    const name = folded(wikiPageName(page))
    return name === whole ? 0 : name.startsWith(whole) ? 1 : name.includes(whole) ? 2 : 3
  }
  return words.length === 0
    ? []
    : wikis
        .flatMap(({ id, pages }) => pages.map((page) => ({ id, ...page })))
        .filter(({ title, heading = '' }) =>
          words.every((word) => folded(`${heading}\n${title}`).includes(word))
        )
        .map((page) => ({ page, rank: rank(page), length: wikiPageName(page).length }))
        .toSorted((a, b) => a.rank - b.rank || a.length - b.length)
        .slice(0, MAX_TITLES)
        .map(({ page }) => page)
}

/** Moves between the rows of the results; false when there is none that way. */
export function focusWikiResult(list: HTMLElement | null, step: 1 | -1): boolean {
  const rows = [...(list?.querySelectorAll<HTMLElement>('[data-wiki-result]') ?? [])]
  const at =
    document.activeElement instanceof HTMLElement ? rows.indexOf(document.activeElement) : -1
  const next = rows[at + step]
  next?.focus()
  return next !== undefined
}

function Title({ page }: { page: Pick<WikiPageRef, 'title' | 'heading'> }): React.JSX.Element {
  const trail = wikiPageTrail(page)
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <span className="max-w-full truncate text-[13px] font-medium text-worktree-sidebar-foreground">
        {wikiPageName(page)}
      </span>
      {trail ? (
        <span className="max-w-full truncate text-xs text-muted-foreground">{trail}</span>
      ) : null}
    </span>
  )
}

export function WikiSearchResults({
  listRef,
  wikis,
  query,
  search: { answer, pending, searchNow },
  onOpen,
  onOpenSettings
}: {
  listRef: React.RefObject<HTMLDivElement | null>
  wikis: readonly GitWikiListed[]
  query: string
  search: WikiSearch
  onOpen: (place: WikiPlace, jump?: WikiJump) => void
  onOpenSettings: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const titles = useMemo(() => titleMatches(wikis, query), [query, wikis])
  const result = answer?.result
  const hits = result?.hits.filter(({ place }) => place) ?? []

  const hitRow = ({
    ref,
    title,
    summary,
    tags,
    snippet,
    sections,
    place
  }: GitWikiHit): React.ReactNode => {
    const parts = sections ?? (place!.match ? [place!.match] : [])
    const [first, ...others] = parts
    const heading = first?.heading || t('wiki.search.pageTop', 'Top of the page')
    return (
      <li key={ref}>
        <button
          type="button"
          data-wiki-result=""
          title={place!.path}
          onClick={() => onOpen(place!, { offset: first?.offset ?? 0 })}
          className={ROW_CLASS}
        >
          <Title page={findWikiPage(wikis, place!) ?? { title }} />
          {summary ? (
            <span className="mt-0.5 line-clamp-2 text-xs leading-5 text-worktree-sidebar-foreground/80">
              {summary}
            </span>
          ) : null}
          {tags ? (
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {tags.join(' · ')}
            </span>
          ) : null}
          <span className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-worktree-sidebar-foreground/80">
            <Hash aria-hidden className="size-3 shrink-0 text-muted-foreground" />
            <span className="truncate">{heading}</span>
          </span>
          <span className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
            {wikiExcerpt(first?.text ?? snippet)}
          </span>
        </button>
        {others.map((section) => (
          <button
            key={section.offset}
            type="button"
            data-wiki-result=""
            onClick={() => onOpen(place!, { offset: section.offset })}
            className={cn(ROW_CLASS, 'flex items-center gap-1 py-1 text-xs text-muted-foreground')}
          >
            <Hash aria-hidden className="size-3 shrink-0" />
            <span className="truncate">
              {section.heading || t('wiki.search.pageTop', 'Top of the page')}
            </span>
          </button>
        ))}
      </li>
    )
  }

  return (
    <div
      ref={listRef}
      className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 worktree-sidebar-scrollbar"
    >
      {titles.length > 0 ? (
        <>
          <h2 className={LABEL_CLASS}>{t('wiki.search.titles', 'Page titles')}</h2>
          <ul>
            {titles.map((page) => (
              <li key={wikiPlaceKey(page)}>
                <button
                  type="button"
                  data-wiki-result=""
                  title={page.path}
                  onClick={() => onOpen(page)}
                  className={cn(ROW_CLASS, 'flex items-center gap-1.5')}
                >
                  <FileText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <Title page={page} />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div role="status" className={cn(LABEL_CLASS, 'flex flex-wrap items-center gap-x-2')}>
        {result ? (
          <span>{wikiSearchMethodText(result, t)}</span>
        ) : pending ? (
          <span>{t('wiki.search.searching', 'Searching…')}</span>
        ) : null}
        {result && wikiSearchNeedsSettings(result) ? (
          <Button variant="link" size="inline" onClick={onOpenSettings}>
            {t('wiki.openSettings', 'Open settings')}
          </Button>
        ) : null}
        {result ? (
          <span className="sr-only">
            {t('wiki.search.count', '{{total}} pages found', { total: hits.length })}
          </span>
        ) : null}
      </div>
      {result && hits.length > 0 ? (
        <ul
          aria-label={t('wiki.search.contents', 'Page contents')}
          aria-busy={pending || undefined}
          className={cn('space-y-1 transition-opacity', pending && 'opacity-60')}
        >
          {hits.map(hitRow)}
        </ul>
      ) : null}
      {result && hits.length === 0 && !pending ? (
        <p className="px-2 py-1 text-xs leading-5 text-muted-foreground">
          {t('wiki.search.none', 'No page matches. Try other words, or a shorter one.')}
        </p>
      ) : null}
      {answer && !result && !pending ? (
        <p role="alert" className="px-2 py-1 text-xs leading-5 text-destructive">
          {t('wiki.search.failed', 'Couldn’t search the wiki.')}{' '}
          <Button variant="link" size="inline" onClick={searchNow}>
            {t('wiki.retry', 'Try again')}
          </Button>
        </p>
      ) : null}
    </div>
  )
}
