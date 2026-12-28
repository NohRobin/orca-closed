import { setImmediate } from 'node:timers/promises'
import type { WikiRelation, WikiRelationLocation } from '../../shared/git-sources/git-wiki'
import { wikiLinks, type WikiOrigin } from '../../shared/git-sources/wiki-links'
import { visitWikiReferences, wikiMarkdownLink } from '../../shared/git-sources/wiki-markdown'
import type { GitWikiPage } from './git-wiki-pages'
import { indexedSections, type IndexedSection } from './wiki-search/wiki-index-sections'
import { readyWikiIndex } from './wiki-search/wiki-indexer'
import { readWikiModel } from './wiki-search/wiki-model-store'
import { wikiSections } from './wiki-search/wiki-sections'
import type { WikiVector, WikiVectorFile } from './wiki-search/wiki-vector-file'

type LinkRelation = Extract<WikiRelation, { kind: 'incoming' | 'outgoing' }>
type LinkIndex = Map<string, LinkRelation[]>
type LinkEvidence = LinkRelation['evidence']
type Summary = {
  sections: { section: IndexedSection; vector: WikiVector }[]
  average: Float64Array
}

const MAX_SIMILAR = 5
const knownLinks = new WeakMap<readonly GitWikiPage[], Promise<LinkIndex>>()
const knownSummaries = new WeakMap<
  readonly GitWikiPage[],
  WeakMap<WikiVectorFile, Map<string, Summary>>
>()

async function indexLinks(pages: readonly GitWikiPage[], origin: WikiOrigin): Promise<LinkIndex> {
  const resolver = wikiLinks(pages, origin)
  const byPath = new Map(pages.map((page) => [page.path, page]))
  const index = new Map(pages.map((page): [string, LinkRelation[]] => [page.path, []]))
  let yielded = performance.now()
  for (const page of pages) {
    // Page sizes differ widely, so give other work a turn by time.
    if (performance.now() - yielded > 25) {
      await setImmediate()
      yielded = performance.now()
    }
    const linked = new Set<string>()
    let sections: ReturnType<typeof wikiSections> | undefined
    visitWikiReferences(page.text, origin, (node, offset) => {
      if (node.type !== 'link') {
        return
      }
      const destination = wikiMarkdownLink(resolver, page, node.url)
      if (
        destination.kind !== 'page' ||
        destination.path === page.path ||
        linked.has(destination.path)
      ) {
        return
      }
      const other = byPath.get(destination.path)
      if (!other) {
        return
      }
      linked.add(other.path)
      const lineStart = offset === 0 ? 0 : page.text.lastIndexOf('\n', offset - 1) + 1
      const end = page.text.indexOf('\n', offset)
      sections ??= wikiSections(page.text)
      const evidence: LinkEvidence = {
        path: page.path,
        heading: sections.findLast(({ start }) => start <= offset)?.heading ?? '',
        offset,
        excerpt: page.text
          .slice(
            Math.max(lineStart, offset - 100),
            Math.min(end === -1 ? page.text.length : end, offset + 200)
          )
          .trim()
      }
      index
        .get(page.path)!
        .push({ kind: 'outgoing', path: other.path, title: other.title, evidence })
      index
        .get(other.path)!
        .push({ kind: 'incoming', path: page.path, title: page.title, evidence })
    })
  }
  return index
}

function dot(left: ArrayLike<number>, right: ArrayLike<number>): number {
  let sum = 0
  for (let i = 0; i < left.length; i += 1) {
    sum += left[i]! * right[i]!
  }
  return sum
}

function summariesOf(
  pages: readonly GitWikiPage[],
  index: WikiVectorFile,
  sections: readonly IndexedSection[]
): Map<string, Summary> {
  const cached = knownSummaries.get(pages) ?? new WeakMap()
  knownSummaries.set(pages, cached)
  const known = cached.get(index)
  if (known) {
    return known
  }
  const summaries = new Map<string, Summary>()
  for (const section of sections) {
    const vector = index.get(section.hash)!
    const path = section.page.path
    const summary = summaries.get(path) ?? {
      sections: [],
      average: new Float64Array(vector.length)
    }
    summary.sections.push({ section, vector })
    for (let i = 0; i < vector.length; i += 1) {
      summary.average[i] = summary.average[i]! + vector[i]!
    }
    summaries.set(path, summary)
  }
  for (const { average } of summaries.values()) {
    // Normalizing the sum gives the same direction as normalizing the average.
    const norm = Math.sqrt(dot(average, average))
    if (norm > 0) {
      for (let i = 0; i < average.length; i += 1) {
        average[i] = average[i]! / norm
      }
    }
  }
  cached.set(index, summaries)
  return summaries
}

const location = ({ page, heading, start }: IndexedSection): WikiRelationLocation => ({
  path: page.path,
  heading,
  offset: start
})

async function closestEvidence(
  from: Summary,
  to: Summary
): Promise<{ from: WikiRelationLocation; to: WikiRelationLocation }> {
  let best = -Infinity
  let pair = { from: location(from.sections[0]!.section), to: location(to.sections[0]!.section) }
  let compared = 0
  for (const left of from.sections) {
    for (const right of to.sections) {
      if (++compared % 512 === 0) {
        await setImmediate()
      }
      const score = dot(left.vector, right.vector)
      if (score > best) {
        best = score
        pair = { from: location(left.section), to: location(right.section) }
      }
    }
  }
  return pair
}

async function similarPages(
  id: string,
  pages: readonly GitWikiPage[],
  path: string,
  linked: ReadonlySet<string>
): Promise<WikiRelation[]> {
  const model = await readWikiModel()
  if (!model) {
    return []
  }
  const sections = await indexedSections(pages)
  const index = readyWikiIndex(id, model, sections)
  if (!index) {
    return []
  }
  const summaries = summariesOf(pages, index, sections)
  const from = summaries.get(path)
  if (!from) {
    return []
  }
  const scored = [...summaries.values()]
    .filter(({ sections: parts }) => parts[0]!.section.page.path !== path)
    .map((to) => ({ to, score: dot(from.average, to.average) }))
  if (!scored.length) {
    return []
  }
  const mean = scored.reduce((sum, { score }) => sum + score, 0) / scored.length
  const deviation = Math.sqrt(
    scored.reduce((sum, { score }) => sum + (score - mean) ** 2, 0) / scored.length
  )
  // A within-wiki baseline adapts to the model; an absolute floor excludes weak neighbors.
  const cutoff = Math.max(0.35, scored.length < 4 ? 0.55 : mean + Math.max(0.02, deviation))
  const best = scored
    .filter(({ score, to }) => score >= cutoff && !linked.has(to.sections[0]!.section.page.path))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SIMILAR)
  const relations: WikiRelation[] = []
  for (const { to } of best) {
    const { path: pagePath, title } = to.sections[0]!.section.page
    relations.push({
      kind: 'similar',
      path: pagePath,
      title,
      evidence: await closestEvidence(from, to)
    })
  }
  return relations
}

function linkIndex(pages: readonly GitWikiPage[], origin: WikiOrigin): Promise<LinkIndex> {
  let index = knownLinks.get(pages)
  if (!index) {
    index = indexLinks(pages, origin)
    knownLinks.set(pages, index)
    void index.catch(() => knownLinks.delete(pages))
  }
  return index
}

export async function wikiRelations(
  id: string,
  pages: readonly GitWikiPage[],
  origin: WikiOrigin,
  path: string
): Promise<WikiRelation[]> {
  const links = (await linkIndex(pages, origin)).get(path) ?? []
  const similar = await similarPages(
    id,
    pages,
    path,
    new Set(links.map((link) => link.path))
  ).catch(() => [])
  return [...links, ...similar]
}
