import { encodeWellFormedURIComponent } from '../text/well-formed-uri-component'

export type WikiCitation = { id: string; path: string; title: string }
export type WikiCitationNavigation = Pick<WikiCitation, 'id' | 'path'> & {
  environmentId: string | null
  sourceWindowKey?: string
}

export const WIKI_CITATION_HREF_PREFIX = '#orca-wiki='
const READ_LINK = 'Orca wiki link: '

export function isWikiCitationPlace(id: unknown, path: unknown): path is string {
  return (
    typeof id === 'string' &&
    /^[a-f0-9]{16}$/.test(id) &&
    typeof path === 'string' &&
    path.length <= 4096 &&
    /\.md$/i.test(path) &&
    // eslint-disable-next-line no-control-regex -- Git names must not be treated as URLs or terminal escapes.
    !/[\u0000-\u001f\u007f\\]/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..')
  )
}

export function wikiCitationLink({ id, path, title }: WikiCitation): string {
  const label = title.replace(/[\r\n]/g, ' ').replace(/[\\[\]*_`<>!&]/g, '\\$&')
  const encoded = encodeWellFormedURIComponent(path).replaceAll('(', '%28').replaceAll(')', '%29')
  return `[${label}](${WIKI_CITATION_HREF_PREFIX}${id}/${encoded})`
}

export function wikiReadCitationLine(citation: WikiCitation): string {
  return READ_LINK + wikiCitationLink(citation)
}

export function readWikiCitation(output: string): WikiCitation | null {
  if (!output.startsWith(READ_LINK)) {
    return null
  }
  const end = output.indexOf('\n')
  const header = output.slice(READ_LINK.length, end === -1 ? undefined : end).trimEnd()
  const match = /^\[(.+)\]\(#orca-wiki=([a-f0-9]{16})\/([A-Za-z0-9%_.!~*'-]+)\)$/.exec(header)
  if (!match) {
    return null
  }
  const [, label, id, encoded] = match
  try {
    const path = decodeURIComponent(encoded!)
    return isWikiCitationPlace(id, path)
      ? { id: id!, path, title: label!.replace(/\\([\\[\]*_`<>!&])/g, '$1') }
      : null
  } catch {
    return null
  }
}
