import type { WikiModelFailure } from './wiki-search-model'

/** A part of a page close to the question, whole. */
export type GitWikiHitSection = {
  heading: string
  text: string
  offset: number
}

export type GitWikiHit = {
  /** What `orca wiki read` takes: the wiki's name and the page's file. */
  ref: string
  title: string
  snippet: string
  /** From a search by meaning, closest first; empty when the closer pages took the room. */
  sections?: GitWikiHitSection[]
  /** Where the closest section of a page without `sections` starts. */
  offset?: number
}

/** Why a search went by keywords. */
export type GitWikiKeywordReason =
  | WikiModelFailure
  | { code: 'not-set' }
  | { code: 'indexing'; done?: number; total?: number }

export type GitWikiSearchResult = {
  /** Absent from a host that only knows keywords. */
  method?: 'semantic' | 'keyword'
  reason?: GitWikiKeywordReason
  hits: GitWikiHit[]
  /** When nothing matched: some page titles, so an agent can try the wiki's own words. */
  titles: string[]
}

export type GitWikiPageResult = {
  ref: string
  title: string
  text: string
  offset: number
  /** Where to go on reading; absent at the end. */
  nextOffset?: number
}

export const GIT_WIKI_READ_CHARS = 6_000
