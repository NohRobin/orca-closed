import type { GitWikiListed, GitWikiListedPage } from '../../../../shared/git-sources/git-wiki'

/** One page of one wiki: two wikis can each have a `Home.md`. */
export type WikiPlace = { id: string; path: string }
export type WikiPageRef = WikiPlace & Pick<GitWikiListedPage, 'title' | 'heading'>

/** Where to go on an opened page; absent keeps to its top. */
export type WikiJump = { offset: number } | { anchor: string } | { scrollTop: number }

export const wikiPlaceKey = ({ id, path }: WikiPlace): string => `${id}/${path}`

export const isSameWikiPlace = (left: WikiPlace | null, right: WikiPlace | null): boolean =>
  left?.id === right?.id && left?.path === right?.path

export function findWikiPage(
  wikis: readonly GitWikiListed[],
  { id, path }: WikiPlace
): WikiPageRef | null {
  const page = wikis.find((wiki) => wiki.id === id)?.pages.find((one) => one.path === path)
  return page ? { id, ...page } : null
}

/** The name of the page a wiki or a documents folder opens with. */
export const wikiHomeName = ({ docs }: Pick<GitWikiListed, 'docs'>): string =>
  docs ? 'readme' : 'home'

export function homeWikiPage(wikis: readonly GitWikiListed[]): WikiPageRef | null {
  for (const wiki of wikis) {
    const name = wikiHomeName(wiki)
    const home = wiki.pages.find(({ title }) => title.toLowerCase() === name)
    if (home) {
      return { id: wiki.id, ...home }
    }
  }
  return null
}

/** `운영/배포` is the page `배포` in the folder `운영`. */
export const wikiTitleParts = (title: string): string[] => {
  const parts = title.normalize('NFC').split('/').filter(Boolean)
  return parts.length > 0 ? parts : [title]
}

type NamedPage = Pick<GitWikiListedPage, 'title' | 'heading'>

/** A page is called what its own heading says, and its file's name otherwise. */
export const wikiPageName = ({ title, heading }: NamedPage): string =>
  heading ?? wikiTitleParts(title).at(-1)!

/** Where a page is, for telling it from others of its name: its folders, and its file's name if that differs. */
export function wikiPageTrail(page: NamedPage): string {
  const parts = wikiTitleParts(page.title)
  return (parts.at(-1) === wikiPageName(page) ? parts.slice(0, -1) : parts).join(' › ')
}
