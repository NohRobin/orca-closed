// `orca wiki`: reads only downloaded pages, so it works while the company network is down.
import {
  GIT_WIKI_READ_CHARS,
  type GitWikiPageResult,
  type GitWikiSearchResult
} from '../../shared/git-sources/git-wiki'
import { GitSourceError } from './git-source-error'
import { gitSnapshotFolder, readGitSources } from './git-source-store'
import { readGitWikiSnapshot } from './git-wiki-pages'
import { searchGitWiki, type SearchablePage } from './git-wiki-search'

const MAX_TITLES = 30

async function readPages(): Promise<SearchablePage[]> {
  const wikis = (await readGitSources()).filter(({ parts, wiki }) => parts.wiki && wiki.snapshot)
  const pages = await Promise.all(
    wikis.map(async ({ name, wiki }) =>
      (await readGitWikiSnapshot(gitSnapshotFolder(wiki.snapshot!))).map((page) => ({
        ...page,
        ref: `${name}:${page.path}`
      }))
    )
  )
  return pages.flat()
}

/** A refresh can replace the snapshot between naming and reading it; the next read finds the new one. */
const allPages = (): Promise<SearchablePage[]> => readPages().catch(readPages)

export async function searchGitWikis(query: string): Promise<GitWikiSearchResult> {
  const pages = await allPages()
  if (pages.length === 0) {
    throw new GitSourceError('not-registered', 'No team wiki is downloaded on this Orca host.')
  }
  const hits = searchGitWiki(pages, query)
  const titles = hits.length > 0 ? [] : pages.slice(0, MAX_TITLES).map(({ title }) => title)
  return { hits, titles }
}

const comparable = (text: string): string => text.normalize('NFC').trim().toLowerCase()

export async function readGitWikiPage(name: string, offset: number): Promise<GitWikiPageResult> {
  const pages = await allPages()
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
