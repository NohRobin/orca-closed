export type GitWikiHit = {
  /** What `orca wiki read` takes: the wiki's name and the page's file. */
  ref: string
  title: string
  snippet: string
}

export type GitWikiSearchResult = {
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
