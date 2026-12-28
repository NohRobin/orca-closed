// Compares a question with every section in memory. A page counts as its best section does.
import type {
  GitWikiHit,
  GitWikiHitSection,
  GitWikiKeywordReason
} from '../../../shared/git-sources/git-wiki'
import type { WikiModelInput } from '../../../shared/git-sources/wiki-search-model'
import type { GitWikiPage } from '../git-wiki-pages'
import { embedWikiTexts } from './wiki-embedding-client'
import { indexedSections, type IndexedSection } from './wiki-index-sections'
import {
  ensureWikiIndexing,
  readyWikiIndex,
  rebuildWikiIndexes,
  scheduleWikiIndexing,
  wikiIndexStatus
} from './wiki-indexer'
import { wikiModelFailureOf } from './wiki-model-failure'
import { readWikiModel } from './wiki-model-store'
import type { WikiVector, WikiVectorFile } from './wiki-vector-file'

const MAX_HITS = 5
const QUESTION_TIMEOUT_MS = 10_000
const SNIPPET_CHARS = 160
// Of 180 questions on a 231-page wiki, one section a page held the answer's own section for 77%;
// three within this many characters, for 91%.
const MAX_PAGE_SECTIONS = 3
const MAX_ANSWER_CHARS = 12_000

export type WikiToSearch = { id: string; pages: GitWikiPage[]; refOf(page: GitWikiPage): string }
type Scored = { section: IndexedSection; ref: string; score: number }

function dot(left: WikiVector, right: WikiVector): number {
  let sum = 0
  for (let at = 0; at < left.length; at += 1) {
    sum += left[at]! * right[at]!
  }
  return sum
}

function snippetOf({ page, start, end }: IndexedSection): string {
  const flat = page.text.slice(start, end).replace(/\s+/g, ' ').trim()
  return flat.length > SNIPPET_CHARS ? `${flat.slice(0, SNIPPET_CHARS)}…` : flat
}

/** The closest pages, with as many of their closest sections as fit, never one cut short. */
function hitsOf(scored: readonly Scored[]): GitWikiHit[] {
  const pages = new Map<string, GitWikiHit & { sections: GitWikiHitSection[] }>()
  let left = MAX_ANSWER_CHARS
  for (const { ref, section } of scored) {
    const { page, heading, start, end } = section
    if (!pages.has(ref) && pages.size < MAX_HITS) {
      pages.set(ref, {
        ref,
        title: page.title,
        snippet: snippetOf(section),
        sections: [],
        offset: start
      })
    }
    const sections = pages.get(ref)?.sections
    const fits = end - start <= left || left === MAX_ANSWER_CHARS
    if (sections && sections.length < MAX_PAGE_SECTIONS && fits) {
      sections.push({ heading, text: page.text.slice(start, end), offset: start })
      left -= end - start
    }
  }
  return [...pages.values()]
}

function notReady(): GitWikiKeywordReason {
  const { failure, done, total } = wikiIndexStatus() ?? {}
  return failure ?? { code: 'indexing', ...(total ? { done, total } : {}) }
}

/** The pages whose closest section is closest to the question, or why keywords have to do. */
export async function searchWikisByMeaning(
  wikis: readonly WikiToSearch[],
  question: string
): Promise<GitWikiHit[] | GitWikiKeywordReason> {
  let model: WikiModelInput | null
  try {
    model = await readWikiModel()
  } catch (error) {
    return wikiModelFailureOf(error)
  }
  if (!model) {
    return { code: 'not-set' }
  }
  ensureWikiIndexing()
  const ready: { wiki: WikiToSearch; sections: IndexedSection[]; index: WikiVectorFile }[] = []
  for (const wiki of wikis) {
    const sections = await indexedSections(wiki.pages)
    const index = readyWikiIndex(wiki.id, model, sections)
    if (!index) {
      return notReady()
    }
    ready.push({ wiki, sections, index })
  }
  let asked: WikiVector
  try {
    const options = { timeoutMs: QUESTION_TIMEOUT_MS }
    asked = (await embedWikiTexts(model, 'query', [question], options))[0]!
  } catch (error) {
    return wikiModelFailureOf(error)
  }
  const scored: Scored[] = []
  for (const { wiki, sections, index } of ready) {
    for (const section of sections) {
      const vector = index.get(section.hash)
      if (vector?.length !== asked.length) {
        // The index changed while the question was away, or the server serves another model now.
        ;(vector ? rebuildWikiIndexes : scheduleWikiIndexing)()
        return { code: 'indexing' }
      }
      scored.push({ section, ref: wiki.refOf(section.page), score: dot(asked, vector) })
    }
  }
  return hitsOf(scored.sort((left, right) => right.score - left.score))
}
