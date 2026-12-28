import React, { useState } from 'react'
import { ArrowLeft, ArrowLeftRight, ArrowRight, FileText, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { wikiExcerpt } from '../list/wiki-excerpt'
import type { WikiJump } from '../wiki-place'
import type { MapNode } from './wiki-map-layout'
import {
  filterMapRelations,
  type MapDirection,
  type MapFilter,
  type MapRelationship
} from './wiki-map-relations'

const ROWS_PER_PAGE = 40

function RelationEvidence({
  row,
  direction,
  from,
  titleOf,
  version,
  onDirection,
  onRead,
  onFollow
}: {
  row: MapRelationship
  direction: MapDirection
  from: MapNode
  titleOf: (path: string) => string
  version: string
  onDirection: (direction: MapDirection) => void
  onRead: (path: string, jump?: WikiJump) => void
  onFollow: (path: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const relation = row[direction]
  const evidence = relation?.evidence
  const excerpt = evidence && wikiExcerpt(evidence.excerpt)
  const destination = direction === 'outgoing' ? row.path : from.path
  const similar = row.similar?.evidence
  return (
    <div className="space-y-3 px-2 pb-3 pt-1">
      {row.incoming && row.outgoing ? (
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label={t('wiki.map.evidenceDirection', 'Evidence direction')}
        >
          <Button
            variant={direction === 'outgoing' ? 'outline' : 'ghost-on-accent'}
            size="xs"
            aria-pressed={direction === 'outgoing'}
            onClick={() => onDirection('outgoing')}
          >
            <ArrowRight aria-hidden /> {t('wiki.map.outgoing', 'Links to')}
          </Button>
          <Button
            variant={direction === 'incoming' ? 'outline' : 'ghost-on-accent'}
            size="xs"
            aria-pressed={direction === 'incoming'}
            onClick={() => onDirection('incoming')}
          >
            <ArrowLeft aria-hidden /> {t('wiki.map.incoming', 'Linked from')}
          </Button>
        </div>
      ) : null}
      {evidence ? (
        <>
          <div>
            <div className="text-xs font-semibold break-words">
              {titleOf(evidence.path)} → {titleOf(destination)}
            </div>
            <div className="text-2xs text-muted-foreground">
              {evidence.heading || t('wiki.search.pageTop', 'Top of the page')}
            </div>
          </div>
          {excerpt ? (
            <blockquote className="border-l-2 border-ring pl-2 text-xs leading-relaxed break-words">
              {excerpt}
            </blockquote>
          ) : null}
        </>
      ) : similar ? (
        <div className="text-xs text-muted-foreground">
          {t('wiki.map.sectionPair', 'Similar sections')}
          <p className="break-words">
            {similar.from.heading || titleOf(similar.from.path)} ↔{' '}
            {similar.to.heading || titleOf(similar.to.path)}
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        {evidence ? (
          <Button
            size="xs"
            variant="outline"
            onClick={() => onRead(evidence.path, { link: evidence.offset, destination, version })}
          >
            <FileText aria-hidden /> {t('wiki.map.openSource', 'Open source page')}
          </Button>
        ) : null}
        <Button size="xs" variant="outline" onClick={() => onFollow(row.path)}>
          <ArrowRight aria-hidden /> {t('wiki.map.follow', 'Follow connection')}
        </Button>
      </div>
    </div>
  )
}

export function WikiMapDetails({
  selected,
  removed,
  rows,
  visible,
  pending,
  failed,
  noEstimates,
  filter,
  relation,
  direction,
  version,
  titleOf,
  onFilter,
  onInspect,
  onDirection,
  onRead,
  onFollow,
  onClear
}: {
  selected: MapNode | undefined
  removed: boolean
  rows: readonly MapRelationship[]
  visible: readonly MapRelationship[]
  pending: boolean
  failed: boolean
  noEstimates: boolean
  filter: MapFilter
  relation: MapRelationship | undefined
  direction: MapDirection
  version: string
  titleOf: (path: string) => string
  onFilter: (filter: MapFilter) => void
  onInspect: (path: string) => void
  onDirection: (direction: MapDirection) => void
  onRead: (path: string, jump?: WikiJump) => void
  onFollow: (path: string) => void
  onClear: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [limit, setLimit] = useState(ROWS_PER_PAGE)
  const filters: { key: MapFilter; label: string; count: number; Icon?: LucideIcon }[] = [
    { key: 'all', label: t('wiki.map.all', 'All'), count: rows.length },
    {
      key: 'outgoing',
      label: t('wiki.map.outgoing', 'Links to'),
      count: filterMapRelations(rows, 'outgoing').length,
      Icon: ArrowRight
    },
    {
      key: 'incoming',
      label: t('wiki.map.incoming', 'Linked from'),
      count: filterMapRelations(rows, 'incoming').length,
      Icon: ArrowLeft
    },
    {
      key: 'mutual',
      label: t('wiki.map.mutual', 'Mutual links'),
      count: filterMapRelations(rows, 'mutual').length,
      Icon: ArrowLeftRight
    }
  ]
  const pageLimit = Math.max(limit, relation ? visible.indexOf(relation) + 1 : 0)
  return (
    <aside
      aria-label={t('wiki.map.details', 'Connection details')}
      className="min-w-0 border-t p-3 @min-[850px]/reading:w-80 @min-[850px]/reading:shrink-0 @min-[850px]/reading:overflow-y-auto @min-[850px]/reading:border-t-0 @min-[850px]/reading:border-l scrollbar-sleek"
    >
      {!selected ? (
        <p role="status" className="py-2 text-sm text-muted-foreground">
          {removed
            ? t('wiki.page.deleted', 'This page was removed from the wiki.')
            : t('wiki.map.select', 'Select a page on the map or in the wiki list.')}
        </p>
      ) : (
        <>
          <div className="flex items-start gap-2">
            <h2
              tabIndex={-1}
              data-wiki-map-detail=""
              className="min-w-0 flex-1 py-1 text-sm font-semibold break-words"
            >
              {selected.title}
            </h2>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('wiki.map.clear', 'Clear selection')}
              onClick={onClear}
            >
              <X aria-hidden />
            </Button>
          </div>
          <Button size="xs" className="mt-1" onClick={() => onRead(selected.path)}>
            <FileText aria-hidden /> {t('wiki.map.read', 'Read page')}
          </Button>
          {pending ? (
            <p role="status" className="mt-3 text-xs text-muted-foreground">
              {t('wiki.map.loading', 'Loading connections…')}
            </p>
          ) : null}
          {failed ? (
            <p role="alert" className="mt-3 text-xs text-muted-foreground">
              {t(
                'wiki.map.failed',
                'Couldn’t load the connections. Refresh the wiki to try again.'
              )}
            </p>
          ) : null}
          {!pending && !failed && rows.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">
              {t('wiki.map.noConnections', 'This page has no connections to other pages.')}
            </p>
          ) : null}
          {rows.length ? (
            <div
              className="mt-3 flex flex-wrap gap-1"
              role="group"
              aria-label={t('wiki.map.filters', 'Filter connections')}
            >
              {filters.map(({ key, count, label, Icon }) => (
                <Button
                  key={key}
                  size="xs"
                  variant={key === filter ? 'secondary' : 'ghost'}
                  aria-pressed={key === filter}
                  disabled={count === 0}
                  onClick={() => {
                    setLimit(ROWS_PER_PAGE)
                    onFilter(key)
                  }}
                >
                  {Icon ? <Icon aria-hidden /> : null}
                  {label} {count}
                </Button>
              ))}
            </div>
          ) : null}
          {noEstimates ? (
            <p role="status" className="mt-3 text-xs text-muted-foreground">
              {t('wiki.map.noEstimates', 'No similar pages, or the search index isn’t ready yet.')}
            </p>
          ) : null}
          <ul className="mt-2 space-y-1">
            {visible.slice(0, pageLimit).map((row) => {
              const isSelected = relation?.path === row.path
              const Glyph =
                row.outgoing && row.incoming
                  ? ArrowLeftRight
                  : row.outgoing
                    ? ArrowRight
                    : row.incoming
                      ? ArrowLeft
                      : null
              const type =
                row.outgoing && row.incoming
                  ? filters[3]!.label
                  : row.outgoing
                    ? filters[1]!.label
                    : row.incoming
                      ? filters[2]!.label
                      : t('wiki.map.estimate', 'Estimate')
              return (
                <li key={row.path} className={isSelected ? 'rounded-md bg-accent' : undefined}>
                  <Button
                    variant="ghost-inset"
                    size="menu"
                    className="h-auto w-full justify-start text-left whitespace-normal"
                    aria-expanded={isSelected}
                    data-wiki-map-relation={row.path}
                    onClick={() => onInspect(row.path)}
                  >
                    {Glyph ? <Glyph aria-hidden /> : <span aria-hidden>≈</span>}
                    <span className="min-w-0 flex-1 break-words">{row.title}</span>
                    <span className="shrink-0 text-2xs text-muted-foreground">{type}</span>
                  </Button>
                  {isSelected ? (
                    <RelationEvidence
                      row={row}
                      direction={direction}
                      from={selected}
                      titleOf={titleOf}
                      version={version}
                      onDirection={onDirection}
                      onRead={onRead}
                      onFollow={onFollow}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
          {visible.length > pageLimit ? (
            <Button
              variant="ghost"
              size="xs"
              className="mt-2"
              onClick={() => setLimit(pageLimit + ROWS_PER_PAGE)}
            >
              {t('wiki.map.more', 'Show more connections')}
            </Button>
          ) : null}
        </>
      )}
    </aside>
  )
}
