// Finds the few wiki pages a question is about, so an agent never has to load the whole wiki.
import type { GitWikiHit, GitWikiHitSection } from '../../shared/git-sources/git-wiki'
import { gitWikiHitPage, type GitWikiPage } from './git-wiki-pages'
import { wikiSections } from './wiki-search/wiki-sections'

export type SearchablePage = GitWikiPage & { ref: string }

const MAX_HITS = 5
const MAX_TERMS = 12
const SNIPPET_CHARS = 160
const MATCH_CHARS = 400
const TITLE_WEIGHT = 8
const HEADING_WEIGHT = 3
// A summary or a tag names a topic of the page, as one of its headings does.
const ABOUT_WEIGHT = HEADING_WEIGHT
const MAX_BODY_SCORE = 4
// Escaped, since the remote host's server is built only with ASCII regexes.
const HANGUL = /[\uAC00-\uD7A3]$/
// A word's stem is part of every form the wiki writes it in (`배포`, `배포는`, `배포를`).
// 에서|으로|까지|부터|에게|은|는|이|가|을|를|에|의|로|와|과|도|만
const PARTICLE =
  /(?<=[\uAC00-\uD7A3]{2})(?:\uC5D0\uC11C|\uC73C\uB85C|\uAE4C\uC9C0|\uBD80\uD130|\uC5D0\uAC8C|\uC740|\uB294|\uC774|\uAC00|\uC744|\uB97C|\uC5D0|\uC758|\uB85C|\uC640|\uACFC|\uB3C4|\uB9CC)$/

const folded = (text: string): string => text.normalize('NFC').toLowerCase()

function termsOf(query: string): string[] {
  const words = folded(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  const long = words.filter((word) => word.length > 1)
  return [...new Set(long.length > 0 ? long : words)].slice(0, MAX_TERMS)
}

function occurrences(text: string, term: string): number {
  let count = 0
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + term.length)) {
    count += 1
  }
  return count
}

type Indexed = {
  page: SearchablePage
  title: string
  about: string
  headings: string
  body: string
}

const holds = ({ title, about, body }: Indexed, term: string): boolean =>
  title.includes(term) || about.includes(term) || body.includes(term)

/** The term as the wiki has it: without its particle, then up to two letters shorter (`신청하려면`). */
function termInPages(term: string, pages: readonly Indexed[]): string | null {
  const stem = term.replace(PARTICLE, '')
  const forms = HANGUL.test(stem) ? [stem, stem.slice(0, -1), stem.slice(0, -2)] : [stem]
  return (
    forms.find(
      (form) => (form === stem || form.length > 1) && pages.some((page) => holds(page, form))
    ) ?? null
  )
}

function snippetOf(page: SearchablePage, terms: readonly string[]): string {
  const text = page.text.normalize('NFC').replace(/\s+/g, ' ').trim()
  const lower = text.toLowerCase()
  const at = terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0)
  const start = Math.max(0, Math.min(...at, text.length) - SNIPPET_CHARS / 4)
  const cut = text.slice(at.length > 0 ? start : 0).slice(0, SNIPPET_CHARS)
  return `${at.length > 0 && start > 0 ? '…' : ''}${cut}${cut.length === SNIPPET_CHARS ? '…' : ''}`
}

const indexedPage = (page: SearchablePage): Indexed => {
  const body = folded(page.text)
  const headings = body.split('\n').filter((line) => /^#{1,6}\s/.test(line))
  const { title = '', summary = '', description = '', tags = [] } = page.about ?? {}
  return {
    page,
    title: folded(`${page.title}\n${title}`),
    about: folded([summary, description, ...tags].join('\n')),
    headings: headings.join('\n'),
    body
  }
}

export function searchGitWiki(pages: readonly SearchablePage[], query: string): GitWikiHit[] {
  const indexed = pages.map(indexedPage)
  const terms = termsOf(query).flatMap((term) => termInPages(term, indexed) ?? [])
  const weights = new Map(
    terms.map((term) => {
      const holding = indexed.filter((page) => holds(page, term))
      return [term, Math.log(1 + indexed.length / holding.length)]
    })
  )
  const scored = indexed.map(({ page, title, about, headings, body }) => ({
    page,
    score: terms.reduce(
      (sum, term) =>
        sum +
        weights.get(term)! *
          ((title.includes(term) ? TITLE_WEIGHT : 0) +
            (headings.includes(term) ? HEADING_WEIGHT : 0) +
            (about.includes(term) ? ABOUT_WEIGHT : 0) +
            Math.min(MAX_BODY_SCORE, Math.log2(1 + occurrences(body, term)))),
      0
    )
  }))
  return scored
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || (left.page.ref < right.page.ref ? -1 : 1))
    .slice(0, MAX_HITS)
    .map(({ page }) => ({
      ref: page.ref,
      ...gitWikiHitPage(page),
      snippet: snippetOf(page, terms)
    }))
}

/** The section of a found page that holds most of the question's words, from its first such line. */
export function keywordMatch(page: GitWikiPage, query: string): GitWikiHitSection {
  const own = [indexedPage({ ...page, ref: '' })]
  const terms = termsOf(query).flatMap((term) => termInPages(term, own) ?? [])
  let best = { score: 0, heading: '', offset: 0, end: page.text.length }
  for (const { heading, start, end } of wikiSections(page.text)) {
    const text = folded(page.text.slice(start, end))
    const name = folded(heading)
    const score = terms.reduce(
      (sum, term) =>
        sum +
        (name.includes(term) ? HEADING_WEIGHT : 0) +
        Math.min(MAX_BODY_SCORE, Math.log2(1 + occurrences(text, term))),
      0
    )
    if (score > best.score) {
      best = { score, heading, offset: start, end }
    }
  }
  const lines = page.text.slice(best.offset, best.end).split('\n')
  // The heading's own line says nothing its section doesn't already show.
  const firstLine = best.heading ? 1 : 0
  const found = lines.findIndex(
    (line, at) => at >= firstLine && terms.some((term) => folded(line).includes(term))
  )
  const text = lines
    .slice(found === -1 ? firstLine : found)
    .join('\n')
    // Hidden front matter is blanks here.
    .trimStart()
    .slice(0, MATCH_CHARS)
  return { heading: best.heading, offset: best.offset, text }
}
