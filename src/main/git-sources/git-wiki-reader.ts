// `orca wiki`: reads only downloaded pages, so it works while the company network is down. A search by
// meaning asks the model server about the question alone.
import { createHash } from 'node:crypto'
import {
  GIT_WIKI_READ_CHARS,
  type GitWikiHit,
  type GitWikiLeftOut,
  type GitWikiListed,
  type GitWikiPageResult,
  type GitWikiPageView,
  type GitWikiPlace,
  type GitWikiSearchResult,
  type WikiImagePart
} from '../../shared/git-sources/git-wiki'
import { readWikiImageIndex, readWikiImagePart } from './git-wiki-images'
import { wikiRelations } from './git-wiki-relations'
import { GitSourceError } from './git-source-error'
import { gitSnapshotFolder, readGitSources } from './git-source-store'
import { readGitWikiDownload, wikiPageSource, type GitWikiPage } from './git-wiki-pages'
import { keywordMatch, searchGitWiki, type SearchablePage } from './git-wiki-search'
import { searchWikisByMeaning } from './wiki-search/wiki-semantic-search'

const MAX_TITLES = 30

type DownloadedWiki = {
  id: string
  name: string
  pages: GitWikiPage[]
  leftOut?: GitWikiLeftOut
}

async function readWikis(): Promise<DownloadedWiki[]> {
  const wikis = (await readGitSources()).filter(({ parts, wiki }) => parts.wiki && wiki.snapshot)
  const names = wikis.map(({ name }) => name)
  return Promise.all(
    wikis.map(async ({ id, name: own, wiki }) => {
      // Two servers can each have a `team/docs`; a ref has to name one of them.
      const name = names.indexOf(own) === names.lastIndexOf(own) ? own : `${own}@${id.slice(0, 8)}`
      const { pages, leftOut } = await readGitWikiDownload(gitSnapshotFolder(wiki.snapshot!))
      return {
        id,
        name,
        pages,
        ...(leftOut?.pages
          ? {
              leftOut: {
                name,
                pages: leftOut.pages,
                ...(leftOut.oversizedPages === undefined
                  ? {}
                  : { oversized: leftOut.oversizedPages })
              }
            }
          : {})
      }
    })
  )
}

/** A refresh can replace the snapshot between naming and reading it; the next read finds the new one. */
const allWikis = (): Promise<DownloadedWiki[]> => readWikis().catch(readWikis)

const DOC_ID = /^doc-[0-9a-f]{16}$/

/** The same for a page as long as its wiki and file are, and nothing a shell reads as its own. */
const docIdOf = (wiki: DownloadedWiki, { path }: GitWikiPage): string =>
  `doc-${createHash('sha256').update(`${wiki.id}\0${path}`).digest('hex').slice(0, 16)}`

const refOf = ({ name }: DownloadedWiki, { path }: GitWikiPage): string => `${name}:${path}`

const searchable = (wikis: readonly DownloadedWiki[]): SearchablePage[] =>
  wikis.flatMap((wiki) => wiki.pages.map((page) => ({ ...page, ref: refOf(wiki, page) })))

/** Each hit with the page it is of, and for a keyword hit the part that matches `query`. */
function withPlaces(
  hits: readonly GitWikiHit[],
  wikis: readonly DownloadedWiki[],
  query?: string
): GitWikiHit[] {
  const pages = new Map(
    wikis.flatMap((wiki) => wiki.pages.map((page) => [refOf(wiki, page), { wiki, page }]))
  )
  return hits.map((hit) => {
    const { wiki, page } = pages.get(hit.ref)!
    const place: GitWikiPlace = { id: wiki.id, path: page.path }
    return {
      ...hit,
      docId: docIdOf(wiki, page),
      place:
        hit.sections || query === undefined ? place : { ...place, match: keywordMatch(page, query) }
    }
  })
}

/** By meaning when that's set up and ready, else by keywords, which need nothing but the pages. */
export async function searchGitWikis(query: string, matches = false): Promise<GitWikiSearchResult> {
  const wikis = await allWikis()
  const pages = searchable(wikis)
  const leftOut = wikis.flatMap((wiki) => wiki.leftOut ?? [])
  const incomplete = leftOut.length > 0 ? { leftOut } : {}
  if (pages.length === 0) {
    if (leftOut.length > 0) {
      return { method: 'keyword', hits: [], titles: [], ...incomplete }
    }
    throw new GitSourceError('not-registered', 'No team wiki is downloaded on this Orca host.')
  }
  const placed = (hits: GitWikiHit[]): GitWikiHit[] =>
    withPlaces(hits, wikis, matches ? query : undefined)
  const found = await searchWikisByMeaning(
    wikis.map((wiki) => ({ ...wiki, refOf: (page) => refOf(wiki, page) })),
    query
  )
  if (Array.isArray(found) && found.length > 0) {
    return { method: 'semantic', hits: placed(found), titles: [], ...incomplete }
  }
  const hits = searchGitWiki(pages, query)
  const titles = hits.length > 0 ? [] : pages.slice(0, MAX_TITLES).map(({ title }) => title)
  return {
    method: 'keyword',
    ...(Array.isArray(found) ? {} : { reason: found }),
    hits: placed(hits),
    titles,
    ...incomplete
  }
}

/** Null too when two pages have the ID, so neither is taken for the other. */
function pageOfDocId(wikis: readonly DownloadedWiki[], docId: string): SearchablePage | null {
  const [found, another] = wikis.flatMap((wiki) =>
    wiki.pages
      .filter((page) => docIdOf(wiki, page) === docId)
      .map((page) => ({ ...page, ref: refOf(wiki, page) }))
  )
  return found && !another ? found : null
}

const exact = (text: string): string => text.normalize('NFC').trim()
const comparable = (text: string): string => exact(text).toLowerCase()

export async function readGitWikiPage(name: string, offset: number): Promise<GitWikiPageResult> {
  const wikis = await allWikis()
  const pages = searchable(wikis)
  const named = (form: (text: string) => string): SearchablePage | undefined =>
    pages.find(({ ref }) => form(ref) === form(name)) ??
    pages.find(({ title, path }) => [title, path].some((own) => form(own) === form(name)))
  // Git can hold `Guide.md` beside `guide.md`.
  const page = DOC_ID.test(name) ? pageOfDocId(wikis, name) : (named(exact) ?? named(comparable))
  if (!page) {
    const leftOut = wikis.reduce((sum, wiki) => sum + (wiki.leftOut?.pages ?? 0), 0)
    throw new GitSourceError(
      'failed',
      `No wiki page is named "${name}". Search for it first.${leftOut ? ` ${leftOut} pages were past the download limits, so it may be one of those: open the wiki in Gitea to check.` : ''}`
    )
  }
  const source = wikiPageSource(page)
  const wiki = wikis.find((one) => refOf(one, page) === page.ref)!
  const { id, leftOut } = wiki
  const end = offset + GIT_WIKI_READ_CHARS
  return {
    place: { id, path: page.path },
    ref: page.ref,
    docId: docIdOf(wiki, page),
    title: page.title,
    ...(page.heading ? { heading: page.heading } : {}),
    text: source.slice(offset, end),
    offset,
    ...(end < source.length ? { nextOffset: end } : {}),
    ...(leftOut ? { leftOut } : {})
  }
}

/** Every registered wiki with its page names, also one that never downloaded. */
export async function listGitWikis(): Promise<GitWikiListed[]> {
  const list = async (): Promise<GitWikiListed[]> =>
    Promise.all(
      (await readGitSources())
        .filter(({ parts }) => parts.wiki)
        .map(async ({ id, name, url, wiki: { snapshot, refreshedAt, error } }) => {
          const { pages, docs, leftOut } = snapshot
            ? await readGitWikiDownload(gitSnapshotFolder(snapshot))
            : { pages: [] }
          return {
            id,
            name,
            url,
            ...(docs ? { docs } : {}),
            ...(leftOut?.pages
              ? {
                  leftOutPages: leftOut.pages,
                  ...(leftOut.oversizedPages === undefined
                    ? {}
                    : { leftOutOversized: leftOut.oversizedPages })
                }
              : {}),
            ...(snapshot ? { version: snapshot } : {}),
            ...(refreshedAt ? { refreshedAt } : {}),
            ...(error ? { error } : {}),
            pages: pages.map(({ path, title, heading }) => ({
              path,
              title,
              ...(heading ? { heading } : {})
            }))
          }
        })
    )
  return list().catch(list)
}

/** The path is only looked up among the downloaded pages; it never names a file on this computer. */
export async function readGitWikiPageView(id: string, path: string): Promise<GitWikiPageView> {
  const read = async (): Promise<GitWikiPageView> => {
    const source = (await readGitSources()).find((candidate) => candidate.id === id)
    const { snapshot } = source?.wiki ?? {}
    if (!source?.parts.wiki || !snapshot) {
      throw new GitSourceError('not-registered')
    }
    const folder = gitSnapshotFolder(snapshot)
    const { pages, docs } = await readGitWikiDownload(folder)
    const page = pages.find((candidate) => candidate.path === path)
    if (!page) {
      return { version: snapshot, text: null }
    }
    const [index, relations] = await Promise.all([
      readWikiImageIndex(folder).catch(() => null),
      wikiRelations(id, pages, { url: source.url, ...(docs ? { docs } : {}) }, path).catch(() => [])
    ])
    return {
      version: snapshot,
      text: wikiPageSource(page),
      images: (index?.pages[path] ?? []).map((image) => {
        const { width, height } = index!.images.find((entry) => entry.path === image) ?? {}
        return { path: image, ...(width && height ? { width, height } : {}) }
      }),
      relations
    }
  }
  return read().catch((error: unknown) => {
    if (error instanceof GitSourceError) {
      throw error
    }
    return read()
  })
}

export async function readGitWikiImage(
  id: string,
  version: string,
  path: string,
  offset: number
): Promise<WikiImagePart | null> {
  const source = (await readGitSources()).find((candidate) => candidate.id === id)
  if (!source?.parts.wiki || source.wiki.snapshot !== version) {
    return null
  }
  return readWikiImagePart(gitSnapshotFolder(version), path, offset).catch(() => null)
}
