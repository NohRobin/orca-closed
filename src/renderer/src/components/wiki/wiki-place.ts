import type { GitWikiListed } from '../../../../shared/git-sources/git-wiki'

/** One page of one wiki: two wikis can each have a `Home.md`. */
export type WikiPlace = { id: string; path: string }
export type WikiPageRef = WikiPlace & { title: string }

/** Where to go on an opened page; absent keeps to its top. */
export type WikiJump =
  | { offset: number }
  | { anchor: string }
  | { scrollTop: number }
  | WikiLinkJump

/** A link's own place. `link` is its offset in that version; in another one, its destination finds it. */
export type WikiLinkJump = { link: number; destination: string; version: string }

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

const isHome = ({ title }: { title: string }): boolean => title.toLowerCase() === 'home'

export function homeWikiPage(wikis: readonly GitWikiListed[]): WikiPageRef | null {
  for (const { id, pages } of wikis) {
    const home = pages.find(isHome)
    if (home) {
      return { id, ...home }
    }
  }
  return null
}

/** `운영/배포` is the page `배포` in the folder `운영`. */
export const wikiTitleParts = (title: string): string[] => {
  const parts = title.normalize('NFC').split('/').filter(Boolean)
  return parts.length > 0 ? parts : [title]
}
