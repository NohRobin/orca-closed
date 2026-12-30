import type { GitSourceFetchState } from './git-sources'
import type { WikiDocs } from './wiki-links'
import type { WikiModelFailure } from './wiki-search-model'

/** A part of a page close to the question, whole. */
export type GitWikiHitSection = {
  heading: string
  text: string
  offset: number
}

export type GitWikiHit = {
  /** For people: the wiki's name and the page's file, which can hold characters a shell runs. */
  ref: string
  /** What an agent passes to `orca wiki read`; absent from an older host. */
  docId?: string
  title: string
  /** What the page calls itself, and what its front matter says of it; absent from an older host. */
  heading?: string
  summary?: string
  tags?: string[]
  snippet: string
  /** From a search by meaning, the closest one always, and then in the order of closeness. */
  sections?: GitWikiHitSection[]
  /** Where the page is; absent from an older host unless the search asks for places. */
  place?: GitWikiPlace
}

/** One page of one registered wiki. */
export type GitWikiPlace = {
  id: string
  path: string
  /** The part a keyword search matched, for a search that asks for places; one by meaning has `sections`. */
  match?: GitWikiHitSection
}

/** Why a search went by keywords. */
export type GitWikiKeywordReason =
  | WikiModelFailure
  | { code: 'not-set' }
  | { code: 'indexing'; done?: number; total?: number }

/** Pages one wiki's download had no room for, so nothing here can find or read them. */
export type GitWikiLeftOut = {
  name: string
  pages: number
  /** Too large by themselves; the others were past what fits in all. Absent when not known. */
  oversized?: number
}

export type GitWikiSearchResult = {
  /** Absent from a host that only knows keywords. */
  method?: 'semantic' | 'keyword'
  reason?: GitWikiKeywordReason
  hits: GitWikiHit[]
  /** When nothing matched: some page titles, so an agent can try the wiki's own words. */
  titles: string[]
  /** Only the wikis with pages missing. */
  leftOut?: GitWikiLeftOut[]
}

/** The headings after the part that was read, so the rest needn't be read to know what's in it. */
export type GitWikiRest = {
  /** The heading whose part was cut and goes on at `nextOffset`. */
  cut?: string
  /** All of them; `headings` leaves out the deepest, then the last, when there are many. */
  total: number
  headings: { heading: string; level: number; offset: number }[]
}

export type GitWikiPageResult = {
  /** Older hosts return only the human-readable ref. */
  place?: Pick<GitWikiPlace, 'id' | 'path'>
  ref: string
  docId?: string
  title: string
  heading?: string
  text: string
  offset: number
  /** Where to go on reading; absent at the end. */
  nextOffset?: number
  /** With `nextOffset`; absent from an older host. */
  rest?: GitWikiRest
  /** Of the page's own wiki. */
  leftOut?: GitWikiLeftOut
}

export const GIT_WIKI_READ_CHARS = 6_000

export type GitWikiListedPage = {
  path: string
  title: string
  /** What the page calls itself, when that isn't empty; absent from an older host. */
  heading?: string
}

/** A registered wiki as the app lists it: the page names, without their text. */
export type GitWikiListed = Pick<GitSourceFetchState, 'refreshedAt' | 'error'> & {
  id: string
  name: string
  url: string
  /** The pages are a repository's own files, their paths from its top. */
  docs?: WikiDocs
  /** How many pages the download had no room for. */
  leftOutPages?: number
  /** Of those, the ones too large by themselves; absent when not known. */
  leftOutOversized?: number
  /** Names the downloaded copy, so a page and a list can be told to be of the same one. */
  version?: string
  pages: GitWikiListedPage[]
}

export type WikiImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/gif'
  | 'image/webp'
  | 'image/svg+xml'

/** A saved picture a page shows, with its size where that is known. */
export type WikiPageImage = { path: string; width?: number; height?: number }

/** Some of a picture's bytes as base64; `size` is all of them. */
export type WikiImagePart = { mime: WikiImageMime; size: number; data: string }

/** One page whole; `text` is null once the wiki no longer has it. */
export type GitWikiPageView = {
  version: string
  text: string | null
  images?: WikiPageImage[]
  relations?: WikiRelation[]
}

export type WikiRelationLocation = { path: string; heading: string; offset: number }

export type WikiRelation = { path: string; title: string } & (
  | { kind: 'incoming' | 'outgoing'; evidence: WikiRelationLocation & { excerpt: string } }
  | { kind: 'similar'; evidence: { from: WikiRelationLocation; to: WikiRelationLocation } }
)

/** `운영/배포` is the page `배포` in the folder `운영`. */
export function wikiTitleParts(title: string): string[] {
  const parts = title.normalize('NFC').split('/').filter(Boolean)
  return parts.length > 0 ? parts : [title]
}

/** A page is called what its own heading says, and its file's name otherwise. */
export function wikiPageName({
  title,
  heading
}: Pick<GitWikiListedPage, 'title' | 'heading'>): string {
  return heading ?? wikiTitleParts(title).at(-1)!
}
