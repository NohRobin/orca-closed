// Compares a question with every section in memory. A page counts as its best section does.
import type {
  GitWikiHit,
  GitWikiHitSection,
  GitWikiKeywordReason
} from '../../../shared/git-sources/git-wiki'
import type { WikiModelInput } from '../../../shared/git-sources/wiki-search-model'
import { gitWikiHitPage, type GitWikiPage } from '../git-wiki-pages'
import { embedWikiTexts } from './wiki-embedding-client'
import { indexedSections, sectionText, type IndexedSection } from './wiki-index-sections'
import {
  catchUpWikiIndex,
  ensureWikiIndexing,
  readyWikiIndex,
  rebuildWikiIndexes,
  scheduleWikiIndexing,
  wikiIndexStatus
} from './wiki-indexer'
import { wikiModelFailureOf } from './wiki-model-failure'
import { currentWikiModelOutage, noteWikiModelFailure } from './wiki-model-outage'
import { readWikiModel } from './wiki-model-store'
import type { WikiVector, WikiVectorFile } from './wiki-vector-file'

const MAX_HITS = 5
// Keywords answer at once, so an agent isn't kept waiting for long before it gets them.
const QUESTION_TIMEOUT_MS = 3_000
const SNIPPET_CHARS = 160
// Of 180 questions on a 231-page wiki, one section a page held the answer's own section for 77%;
// three within this many characters, for 91%.
const MAX_PAGE_SECTIONS = 3
const ANSWER_CHARS = 14_000

export type WikiToSearch = { id: string; pages: GitWikiPage[]; refOf(page: GitWikiPage): string }
type Scored = { section: IndexedSection; ref: string; score: number }

function dot(left: WikiVector, right: WikiVector): number {
  let sum = 0
  for (let at = 0; at < left.length; at += 1) {
    sum += left[at]! * right[at]!
  }
  return sum
}

function snippetOf(section: IndexedSection): string {
  const flat = sectionText(section).replace(/\s+/g, ' ').trim()
  return flat.length > SNIPPET_CHARS ? `${flat.slice(0, SNIPPET_CHARS)}…` : flat
}

/** The closest pages, each with its closest section, then more of theirs as far as they fit. */
function hitsOf(scored: readonly Scored[]): GitWikiHit[] {
  const pages = new Map<string, GitWikiHit & { sections: GitWikiHitSection[] }>()
  const others: Scored[] = []
  let left = ANSWER_CHARS
  const add = (sections: GitWikiHitSection[], { section }: Scored): void => {
    const { heading, start, end } = section
    sections.push({ heading, text: sectionText(section), offset: start })
    left -= end - start
  }
  for (const one of scored) {
    const { ref, section } = one
    if (pages.has(ref)) {
      others.push(one)
    } else if (pages.size < MAX_HITS) {
      const sections: GitWikiHitSection[] = []
      pages.set(ref, {
        ref,
        ...gitWikiHitPage(section.page),
        snippet: snippetOf(section),
        sections
      })
      add(sections, one)
    }
  }
  for (const one of others) {
    const { sections } = pages.get(one.ref)!
    if (sections.length < MAX_PAGE_SECTIONS && one.section.end - one.section.start <= left) {
      add(sections, one)
    }
  }
  return [...pages.values()]
}

function notReady(): GitWikiKeywordReason {
  const { failure, done = 0, total = 0 } = wikiIndexStatus() ?? {}
  return failure ?? { code: 'indexing', ...(done < total ? { done, total } : {}) }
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
      catchUpWikiIndex()
      return notReady()
    }
    ready.push({ wiki, sections, index })
  }
  const outage = currentWikiModelOutage(model, QUESTION_TIMEOUT_MS)
  if (outage) {
    return outage
  }
  let asked: WikiVector
  try {
    const options = { timeoutMs: QUESTION_TIMEOUT_MS }
    asked = (await embedWikiTexts(model, 'query', [question], options))[0]!
  } catch (error) {
    const failure = wikiModelFailureOf(error)
    noteWikiModelFailure(model, failure)
    return failure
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
