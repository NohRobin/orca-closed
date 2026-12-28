import type { WikiRelation } from '../../../../../shared/git-sources/git-wiki'

type DirectRelation = Extract<WikiRelation, { kind: 'incoming' | 'outgoing' }>
type SimilarRelation = Extract<WikiRelation, { kind: 'similar' }>
export type MapDirection = 'outgoing' | 'incoming'
export type MapFilter = 'all' | MapDirection | 'mutual'
export type MapRelationship = {
  path: string
  title: string
  incoming?: DirectRelation
  outgoing?: DirectRelation
  similar?: SimilarRelation
}

export function groupMapRelations(relations: readonly WikiRelation[]): MapRelationship[] {
  const grouped = new Map<string, MapRelationship>()
  for (const relation of relations) {
    const entry = grouped.get(relation.path) ?? { path: relation.path, title: relation.title }
    if (relation.kind === 'similar') {
      entry.similar = relation
    } else {
      entry[relation.kind] = relation
    }
    grouped.set(entry.path, entry)
  }
  return [...grouped.values()]
}

const byTitle = new Intl.Collator(undefined, { numeric: true })

/** Mutual links first and estimates last, each by title. */
export function sortMapRelations(rows: readonly MapRelationship[]): MapRelationship[] {
  return rows.toSorted(
    (a, b) =>
      Number(!a.outgoing && !a.incoming) - Number(!b.outgoing && !b.incoming) ||
      Number(Boolean(b.outgoing && b.incoming)) - Number(Boolean(a.outgoing && a.incoming)) ||
      byTitle.compare(a.title, b.title)
  )
}

export function filterMapRelations(rows: readonly MapRelationship[], filter: MapFilter) {
  return filter === 'all'
    ? rows
    : rows.filter((row) => (filter === 'mutual' ? row.incoming && row.outgoing : row[filter]))
}

export function relationDirection(row: MapRelationship, filter: MapFilter): MapDirection {
  return filter === 'incoming' || !row.outgoing ? 'incoming' : 'outgoing'
}
