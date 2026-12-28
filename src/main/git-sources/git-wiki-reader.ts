// `orca wiki`: reads only downloaded pages, so it works while the company network is down. A search by
// meaning asks the model server about the question alone.
import {
  GIT_WIKI_READ_CHARS,
  type GitWikiHit,
  type GitWikiListed,
  type GitWikiPageResult,
  type GitWikiPageView,
  type GitWikiPlace,
  type WikiGraph,
  type WikiRelation,
  type GitWikiSearchResult
} from '../../shared/git-sources/git-wiki'
import { readWikiImage, readWikiImageIndex } from './git-wiki-images'
import { wikiGraph, wikiRelations } from './git-wiki-relations'
import { GitSourceError } from './git-source-error'
import { gitSnapshotFolder, readGitSources } from './git-source-store'
import { readGitWikiSnapshot, type GitWikiPage } from './git-wiki-pages'
import { keywordMatch, searchGitWiki, type SearchablePage } from './git-wiki-search'
import { searchWikisByMeaning } from './wiki-search/wiki-semantic-search'

const MAX_TITLES = 30

type DownloadedWiki = { id: string; name: string; pages: GitWikiPage[] }

async function readWikis(): Promise<DownloadedWiki[]> {
  const wikis = (await readGitSources()).filter(({ parts, wiki }) => parts.wiki && wiki.snapshot)
  const names = wikis.map(({ name }) => name)
  return Promise.all(
    wikis.map(async ({ id, name, wiki }) => ({
      id,
      // Two servers can each have a `team/docs`; a ref has to name one of them.
      name: names.indexOf(name) === names.lastIndexOf(name) ? name : `${name}@${id.slice(0, 8)}`,
      pages: await readGitWikiSnapshot(gitSnapshotFolder(wiki.snapshot!))
    }))
  )
}

/** A refresh can replace the snapshot between naming and reading it; the next read finds the new one. */
const allWikis = (): Promise<DownloadedWiki[]> => readWikis().catch(readWikis)

const refOf = ({ name }: DownloadedWiki, { path }: GitWikiPage): string => `${name}:${path}`

const searchable = (wikis: readonly DownloadedWiki[]): SearchablePage[] =>
  wikis.flatMap((wiki) => wiki.pages.map((page) => ({ ...page, ref: refOf(wiki, page) })))

/** Each hit with the page it is of, and for a keyword hit the part that matched. */
function withPlaces(
  hits: readonly GitWikiHit[],
  wikis: readonly DownloadedWiki[],
  query: string
): GitWikiHit[] {
  const pages = new Map(
    wikis.flatMap((wiki) => wiki.pages.map((page) => [refOf(wiki, page), { id: wiki.id, page }]))
  )
  return hits.map((hit) => {
    const { id, page } = pages.get(hit.ref)!
    const place: GitWikiPlace = { id, path: page.path }
    return { ...hit, place: hit.sections ? place : { ...place, match: keywordMatch(page, query) } }
  })
}

/** By meaning when that's set up and ready, else by keywords, which need nothing but the pages. */
export async function searchGitWikis(query: string, places = false): Promise<GitWikiSearchResult> {
  const wikis = await allWikis()
  const pages = searchable(wikis)
  if (pages.length === 0) {
    throw new GitSourceError('not-registered', 'No team wiki is downloaded on this Orca host.')
  }
  const placed = (hits: GitWikiHit[]): GitWikiHit[] =>
    places ? withPlaces(hits, wikis, query) : hits
  const found = await searchWikisByMeaning(
    wikis.map((wiki) => ({ ...wiki, refOf: (page) => refOf(wiki, page) })),
    query
  )
  if (Array.isArray(found) && found.length > 0) {
    return { method: 'semantic', hits: placed(found), titles: [] }
  }
  const hits = searchGitWiki(pages, query)
  const titles = hits.length > 0 ? [] : pages.slice(0, MAX_TITLES).map(({ title }) => title)
  return {
    method: 'keyword',
    ...(Array.isArray(found) ? {} : { reason: found }),
    hits: placed(hits),
    titles
  }
}

const comparable = (text: string): string => text.normalize('NFC').trim().toLowerCase()

export async function readGitWikiPage(name: string, offset: number): Promise<GitWikiPageResult> {
  const pages = searchable(await allWikis())
  const wanted = comparable(name)
  const page =
    pages.find(({ ref }) => comparable(ref) === wanted) ??
    pages.find(({ title, path }) => [title, path].some((own) => comparable(own) === wanted))
  if (!page) {
    throw new GitSourceError('failed', `No wiki page is named "${name}". Search for it first.`)
  }
  const end = offset + GIT_WIKI_READ_CHARS
  return {
    ref: page.ref,
    title: page.title,
    text: page.text.slice(offset, end),
    offset,
    ...(end < page.text.length ? { nextOffset: end } : {})
  }
}

/** Every registered wiki with its page names, also one that never downloaded. */
export async function listGitWikis(): Promise<GitWikiListed[]> {
  const list = async (): Promise<GitWikiListed[]> =>
    Promise.all(
      (await readGitSources())
        .filter(({ parts }) => parts.wiki)
        .map(async ({ id, name, url, wiki: { snapshot, refreshedAt, error } }) => {
          const pages = snapshot ? await readGitWikiSnapshot(gitSnapshotFolder(snapshot)) : []
          return {
            id,
            name,
            url,
            ...(snapshot ? { version: snapshot } : {}),
            ...(refreshedAt ? { refreshedAt } : {}),
            ...(error ? { error } : {}),
            pages: pages.map(({ path, title }) => ({ path, title }))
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
    const pages = await readGitWikiSnapshot(folder)
    const page = pages.find((candidate) => candidate.path === path)
    if (!page) {
      return { version: snapshot, text: null }
    }
    const [index, relations] = await Promise.all([
      readWikiImageIndex(folder).catch(() => null),
      wikiRelations(id, pages, source.url, path).catch(() => [])
    ])
    return { version: snapshot, text: page.text, images: index?.pages[path] ?? [], relations }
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
  path: string
): Promise<string | null> {
  const source = (await readGitSources()).find((candidate) => candidate.id === id)
  if (!source?.parts.wiki || source.wiki.snapshot !== version) {
    return null
  }
  return readWikiImage(gitSnapshotFolder(version), path).catch(() => null)
}

async function wikiSnapshot(id: string, version: string) {
  const source = (await readGitSources()).find((candidate) => candidate.id === id)
  if (!source?.parts.wiki || source.wiki.snapshot !== version) {
    return null
  }
  try {
    return { pages: await readGitWikiSnapshot(gitSnapshotFolder(version)), url: source.url }
  } catch (error) {
    const current = (await readGitSources()).find((candidate) => candidate.id === id)
    if (current?.wiki.snapshot !== version) {
      return null
    }
    throw error
  }
}

export async function readGitWikiGraph(id: string, version: string): Promise<WikiGraph | null> {
  const snapshot = await wikiSnapshot(id, version)
  return snapshot && wikiGraph(snapshot.pages, snapshot.url)
}

export async function readGitWikiRelations(
  id: string,
  version: string,
  path: string,
  includeSimilar: boolean
): Promise<WikiRelation[] | null> {
  const snapshot = await wikiSnapshot(id, version)
  return snapshot?.pages.some((page) => page.path === path)
    ? wikiRelations(id, snapshot.pages, snapshot.url, path, includeSimilar)
    : null
}
