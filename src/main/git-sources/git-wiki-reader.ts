// `orca wiki`: reads only downloaded pages, so it works while the company network is down. A search by
// meaning asks the model server about the question alone.
import {
  GIT_WIKI_READ_CHARS,
  type GitWikiPageResult,
  type GitWikiSearchResult
} from '../../shared/git-sources/git-wiki'
import { GitSourceError } from './git-source-error'
import { gitSnapshotFolder, readGitSources } from './git-source-store'
import { readGitWikiSnapshot, type GitWikiPage } from './git-wiki-pages'
import { searchGitWiki, type SearchablePage } from './git-wiki-search'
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

/** By meaning when that's set up and ready, else by keywords, which need nothing but the pages. */
export async function searchGitWikis(query: string): Promise<GitWikiSearchResult> {
  const wikis = await allWikis()
  const pages = searchable(wikis)
  if (pages.length === 0) {
    throw new GitSourceError('not-registered', 'No team wiki is downloaded on this Orca host.')
  }
  const found = await searchWikisByMeaning(
    wikis.map((wiki) => ({ ...wiki, refOf: (page) => refOf(wiki, page) })),
    query
  )
  if (Array.isArray(found) && found.length > 0) {
    return { method: 'semantic', hits: found, titles: [] }
  }
  const hits = searchGitWiki(pages, query)
  const titles = hits.length > 0 ? [] : pages.slice(0, MAX_TITLES).map(({ title }) => title)
  return { method: 'keyword', ...(Array.isArray(found) ? {} : { reason: found }), hits, titles }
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
