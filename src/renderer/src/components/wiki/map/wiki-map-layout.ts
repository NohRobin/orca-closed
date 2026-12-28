import type { GitWikiListed, WikiGraph } from '../../../../../shared/git-sources/git-wiki'
import { linkCommunities } from './wiki-map-communities'

export type MapPoint = { x: number; y: number }
export type MapNode = MapPoint & {
  path: string
  title: string
  degree: number
  region: number
  radius: number
}
/** The point is where its name goes. `title` is null for the pages that no group links to. */
export type MapRegion = MapPoint & { region: number; title: string | null; count: number }

export const MAP_WIDTH = 1000
export const MAP_HEIGHT = 740

/** Where each group goes, largest first; the last one is for pages outside every group. */
const MAP_SLOTS = [
  { x: 490, y: 173, rx: 143, ry: 96 },
  { x: 525, y: 428, rx: 130, ry: 102 },
  { x: 220, y: 296, rx: 108, ry: 105 },
  { x: 775, y: 274, rx: 102, ry: 104 },
  { x: 802, y: 510, rx: 91, ry: 76 },
  { x: 246, y: 496, rx: 99, ry: 67 },
  { x: 613, y: 636, rx: 125, ry: 44 }
]
const REST = MAP_SLOTS.length - 1
const GOLDEN_ANGLE = 2.399963

export const regionTone = (region: number): string => `var(--chart-${(region % 5) + 1})`

/** Groups of page numbers per slot. Links to a hub such as Home say nothing about a page's group. */
function groupPages(neighbors: readonly Set<number>[], order: readonly number[]): number[][] {
  const hubSize = Math.max(20, neighbors.length * 0.4)
  const isHub = (index: number): boolean => neighbors[index]!.size > hubSize
  const labels = linkCommunities(
    neighbors.map((linked, index) =>
      isHub(index) ? [] : [...linked].filter((other) => !isHub(other))
    )
  )
  const groups = new Map<number, number[]>()
  for (const index of order) {
    const group = groups.get(labels[index]!)
    if (group) {
      group.push(index)
    } else {
      groups.set(labels[index]!, [index])
    }
  }
  const smallest = Math.max(2, neighbors.length * 0.02)
  const ranked = [...groups.values()].sort((a, b) => b.length - a.length)
  const slots = ranked.filter((group, rank) => rank < REST && group.length >= smallest)
  const slotOf = new Map(slots.flatMap((group, slot) => group.map((index) => [index, slot])))
  const joined: number[][] = Array.from({ length: MAP_SLOTS.length }, () => [])
  for (const group of ranked.slice(slots.length)) {
    const votes = slots.map(() => 0)
    for (const index of group) {
      for (const other of neighbors[index]!) {
        const slot = slotOf.get(other)
        if (slot !== undefined) {
          votes[slot]! += 1
        }
      }
    }
    const most = Math.max(0, ...votes)
    joined[most > 0 ? votes.indexOf(most) : REST]!.push(...group)
  }
  return joined.map((more, slot) => [...(slots[slot] ?? []), ...more])
}

/** The same pages and links always give the same map. */
export function layoutWikiMap(pages: GitWikiListed['pages'], graph: WikiGraph) {
  const neighbors = pages.map(() => new Set<number>())
  for (const [from, to] of graph.edges) {
    neighbors[from]?.add(to)
    neighbors[to]?.add(from)
  }
  const order = pages
    .map((_, index) => index)
    .sort((a, b) => neighbors[b]!.size - neighbors[a]!.size || a - b)
  const titleOf = (index: number): string => graph.headings[index] || pages[index]!.title
  const nodes: MapNode[] = []
  const regions: MapRegion[] = []
  for (const [region, members] of groupPages(neighbors, order).entries()) {
    if (!members.length) {
      continue
    }
    const { x, y, rx, ry } = MAP_SLOTS[region]!
    regions.push({
      x,
      y: y + ry + 14,
      region,
      title: region === REST ? null : titleOf(members[0]!),
      count: members.length
    })
    const room = Math.sqrt((Math.PI * rx * ry) / members.length) * 0.42
    for (const [i, index] of members.entries()) {
      const angle = i * GOLDEN_ANGLE
      const distance = Math.sqrt(i / members.length)
      const degree = neighbors[index]!.size
      nodes[index] = {
        path: pages[index]!.path,
        title: titleOf(index),
        x: Math.round(x + distance * rx * Math.cos(angle)),
        y: Math.round(y + distance * ry * Math.sin(angle)),
        region,
        degree,
        radius: Math.min(room, 8, 3.4 + Math.log2(degree + 1) * 0.75)
      }
    }
  }
  return {
    nodes,
    byPath: new Map(nodes.map((node) => [node.path, node])),
    regions,
    edges: graph.edges
      .map(([from, to]) => {
        const a = nodes[from]
        const b = nodes[to]
        return a && b ? `M${a.x},${a.y}L${b.x},${b.y}` : ''
      })
      .join('')
  }
}

export type MapLayout = ReturnType<typeof layoutWikiMap>
