import { wikiPageName } from './git-wiki'
import { encodeWellFormedURIComponent } from '../text/well-formed-uri-component'

/** `offset` is where in the page's text the reading started, when that wasn't its top. */
export type WikiCitation = {
  id: string
  path: string
  title: string
  ref?: string
  offset?: number
}
export type WikiCitationNavigation = Pick<WikiCitation, 'id' | 'path' | 'offset'> & {
  environmentId: string | null
  sourceWindowKey?: string
}

export const WIKI_CITATION_HREF_PREFIX = '#orca-wiki='
const READ_LINK = 'Orca wiki link: '
const READ_RECEIPT = 'Orca wiki read: '

export function hasWikiReadCitation(output: string): boolean {
  return output.startsWith(READ_RECEIPT) || output.startsWith(READ_LINK)
}

/** The CLI writes the receipt before the page, keeping receipt lines reserved for Orca. */
export function wikiReadCitationOutput(
  page: string,
  citation: (WikiCitation & { ref: string }) | null,
  body: string
): string {
  const receipt = JSON.stringify(citation ? { ...citation, page } : null)
  const link = citation ? `${wikiReadCitationLine(citation)}\n` : ''
  return `${READ_RECEIPT}${receipt}\n${link}${body.replaceAll(READ_RECEIPT, 'Orca wiki read\\: ')}`
}

function wikiReadReceipt(line: string, pages: ReadonlySet<string>): WikiCitation | null {
  try {
    const value: unknown = JSON.parse(line.slice(READ_RECEIPT.length))
    if (
      !value ||
      typeof value !== 'object' ||
      !(
        'page' in value &&
        typeof value.page === 'string' &&
        pages.has(value.page.normalize('NFC').trim())
      ) ||
      !(
        'id' in value &&
        typeof value.id === 'string' &&
        'path' in value &&
        isWikiCitationPlace(value.id, value.path)
      ) ||
      !('title' in value && typeof value.title === 'string') ||
      !('ref' in value && typeof value.ref === 'string' && value.ref.endsWith(`:${value.path}`))
    ) {
      return null
    }
    return {
      id: value.id,
      path: value.path,
      title: value.title,
      ref: value.ref,
      ...('offset' in value && isWikiSectionOffset(value.offset) ? { offset: value.offset } : {})
    }
  } catch {
    return null
  }
}

export function readWikiCitations(output: string, pages: readonly string[]): WikiCitation[] {
  if (!output.startsWith(READ_RECEIPT)) {
    const legacy = readWikiCitation(output)
    return legacy ? [{ ...legacy, title: wikiPageName(legacy) }] : []
  }
  const requested = new Set(pages.map((page) => page.normalize('NFC').trim()))
  const citations: WikiCitation[] = []
  for (const line of output.split('\n')) {
    if (line.startsWith(READ_RECEIPT)) {
      const citation = wikiReadReceipt(line, requested)
      if (citation) {
        citations.push(citation)
      }
    }
  }
  return citations
}

export function wikiCitationLabels(citations: readonly WikiCitation[]): string[] {
  const titles = new Set<string>()
  const duplicates = new Set<string>()
  for (const { title } of citations) {
    if (titles.has(title)) {
      duplicates.add(title)
    }
    titles.add(title)
  }
  return citations.map(({ title, ref, path, id }) =>
    duplicates.has(title) ? `${title} (${ref ?? `${path} · ${id}`})` : title
  )
}

export function isWikiSectionOffset(offset: unknown): offset is number {
  return typeof offset === 'number' && Number.isSafeInteger(offset) && offset > 0
}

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

function readWikiCitation(output: string): WikiCitation | null {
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
