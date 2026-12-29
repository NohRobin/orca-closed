// Where a link written in a wiki page leads. The host asks to learn which pages are related, and the
// app to open them, so both read a link the way Gitea 28 does: names start at the wiki's root, `-` is a
// space, and `/wiki/raw/…` is a file.

import {
  canonicalPath,
  decoded,
  docsLinks,
  docsWebAddress,
  repositoryWebAddress
} from './docs-links'

export type WikiPageName = { path: string; title: string }

/** What of an ordinary repository was downloaded as its documents. */
export type WikiDocs = {
  /** Empty for the whole repository. */
  folder: string
  revision: { kind: 'branch' | 'tag' | 'commit'; name: string }
}

/** Where pages come from: a repository's wiki, or with `docs` its own Markdown files. */
export type WikiOrigin = { url: string; docs?: WikiDocs }

/** The name of the page a wiki or a documents folder opens with. */
export const wikiHomeName = ({ docs }: { docs?: unknown }): string => (docs ? 'readme' : 'home')

export type WikiLinkTarget =
  | { kind: 'page'; path: string; anchor?: string }
  | { kind: 'anchor'; anchor: string }
  /** Another file of the wiki's repository, such as an image. */
  | { kind: 'file'; path: string }
  | { kind: 'web'; url: string }
  | { kind: 'missing' }
  /** Nothing Orca opens: a script, a local file, a network share or an address with a password. */
  | { kind: 'blocked' }

export type WikiLinks = {
  /** A Markdown or HTML address on the page `from`. */
  resolve(href: string, from: WikiPageName): WikiLinkTarget
  /** What `[[…]]` names on the page `from`. */
  resolveName(name: string, from: WikiPageName): WikiLinkTarget
  imagePath(address: string, from: WikiPageName): string | null
}

const DASH_MARKER = /\.-(?=\/|$)/g
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const FILE_EXTENSION = /\.[a-z0-9]{1,8}$/i

/** One spelling for the forms a page's name takes in links: case, `-`, `.md` and Unicode form. */
const nameKey = (name: string): string =>
  name
    .normalize('NFC')
    .replace(/\.md$/i, '')
    .replace(DASH_MARKER, '')
    .replaceAll('-', ' ')
    .toLowerCase()

/** The path below the root, or null when `..` leaves it. */
function normalizedPath(segments: readonly string[]): string | null {
  const path: string[] = []
  for (const segment of segments) {
    if (segment === '..') {
      if (path.pop() === undefined) {
        return null
      }
    } else if (segment && segment !== '.') {
      path.push(segment)
    }
  }
  return path.join('/')
}

/** Where all of it is on the web, or null for a repository registered by an SSH address. */
export function wikiWebAddress({ url, docs }: WikiOrigin): string | null {
  if (docs) {
    return docsWebAddress(url, docs, docs.folder)
  }
  const repository = repositoryWebAddress(url)
  return repository && `${repository}/wiki`
}

const encodedPath = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

/** The page's address in Gitea, or the wiki's own when Gitea can't show the page. */
export function wikiPageWebAddress(origin: WikiOrigin, path: string): string | null {
  if (origin.docs) {
    return docsWebAddress(origin.url, origin.docs, path)
  }
  const wiki = wikiWebAddress(origin)
  // Gitea answers 404 for a page in a real folder; one it made itself has `%2F` in its file name.
  if (!wiki || path.includes('/')) {
    return wiki
  }
  const file = path.replace(/\.md$/i, '')
  const name = decoded(file.replaceAll('+', ' '))
  const webName = file.endsWith('.-') ? name : name.replaceAll(' ', '-')
  return `${wiki}/${encodeURIComponent(webName).replaceAll('%20', '+')}`
}

/** Another file, such as an image that wasn't downloaded. */
export function wikiFileWebAddress(origin: WikiOrigin, path: string): string | null {
  if (origin.docs) {
    return docsWebAddress(origin.url, origin.docs, path)
  }
  const wiki = wikiWebAddress(origin)
  return wiki && `${wiki}/raw/${encodedPath(path)}`
}

export function wikiLinks(pages: readonly WikiPageName[], origin: WikiOrigin): WikiLinks {
  if (origin.docs) {
    return docsLinks(pages, origin.url, origin.docs)
  }
  const byPath = new Map(pages.map(({ path }) => [path.normalize('NFC'), path]))
  const byName = new Map<string, string>()
  for (const { path, title } of pages) {
    const key = nameKey(title)
    if (!byName.has(key)) {
      byName.set(key, path)
    }
  }
  const wiki = URL.parse(wikiWebAddress(origin) ?? '')
  const own = wiki && `${canonicalPath(wiki.pathname)}/`

  const pageAt = (path: string): string | undefined =>
    byPath.get(path.normalize('NFC')) ?? byName.get(nameKey(path))

  const inWiki = (address: string, from: WikiPageName, fromRoot = false): WikiLinkTarget => {
    const [, written = '', fragment] = /^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/s.exec(address) ?? []
    const segments = written.split('/')
    if (segments[0] === 'raw' && fromRoot) {
      const path = normalizedPath(segments.slice(1).flatMap((part) => decoded(part).split('/')))
      return path ? { kind: 'file', path } : { kind: 'missing' }
    }
    const folders = fromRoot ? [[]] : [[], from.title.split('/').slice(0, -1)]
    // Decoded once, before `..` is looked for, so `%2e%2e` can't leave the wiki either.
    const names = segments.flatMap((segment) => decoded(segment).split('/'))
    const paths = folders.flatMap((folder) => normalizedPath([...folder, ...names]) || [])
    for (const path of paths) {
      const page = pageAt(path)
      if (page) {
        const anchor = decoded(fragment ?? '')
        return { kind: 'page', path: page, ...(anchor ? { anchor } : {}) }
      }
    }
    const file = paths[0]
    return file && FILE_EXTENSION.test(file) && !/\.md$/i.test(file)
      ? { kind: 'file', path: file }
      : { kind: 'missing' }
  }

  const resolve = (href: string, from: WikiPageName): WikiLinkTarget => {
    const address = href.trim()
    if (address.startsWith('#')) {
      return { kind: 'anchor', anchor: decoded(address.slice(1)) }
    }
    // eslint-disable-next-line no-control-regex -- URL parsers drop these, hiding what follows.
    if (!address || address.startsWith('//') || /[\\\u0000-\u001f]/.test(address)) {
      return { kind: 'blocked' }
    }
    if (SCHEME.test(address)) {
      const url = URL.parse(address)
      if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) {
        return { kind: 'blocked' }
      }
      const path = canonicalPath(url.pathname)
      return own && url.origin === wiki.origin && path.startsWith(own)
        ? inWiki(path.slice(own.length) + url.hash, from, true)
        : { kind: 'web', url: url.href }
    }
    if (address.startsWith('/')) {
      const end = address.search(/[?#]|$/)
      const path = canonicalPath(address.slice(0, end))
      return inWiki(
        path.slice(own && path.startsWith(own) ? own.length : 1) + address.slice(end),
        from,
        true
      )
    }
    return inWiki(address, from)
  }

  return {
    imagePath: (href) => {
      const address = href.trim()
      // eslint-disable-next-line no-control-regex -- Git paths and URL parsing must agree.
      if (!address || address.startsWith('//') || /[\\\u0000-\u001f]/.test(address)) {
        return null
      }
      const raw = own && `${own}raw/`
      let path = canonicalPath(address.split(/[?#]/, 1)[0]!)
      if (SCHEME.test(address)) {
        const url = URL.parse(address)
        if (!url || !raw || url.origin !== wiki?.origin || url.username || url.password) {
          return null
        }
        // Inspect the original path: URL parsing strips dot segments before validation.
        path = canonicalPath(address.split(/[?#]/, 1)[0]!.replace(/^https?:\/\/[^/]+/i, ''))
        if (!path.startsWith(raw)) {
          return null
        }
      }
      const local = raw && path.startsWith(raw) ? path.slice(raw.length) : path.replace(/^\//, '')
      const decodedPath = local.split('/').map(decoded).join('/')
      // eslint-disable-next-line no-control-regex -- Decoded Git paths also cannot contain controls.
      if (/[\\\u0000-\u001f]/.test(decodedPath)) {
        return null
      }
      const segments = decodedPath.split('/')
      return segments.includes('..') ? null : normalizedPath(segments) || null
    },
    resolve,
    resolveName: (name, from) => {
      // A title may hold `?`, `#` or `:`, so the whole name is tried before it's read as an address.
      const page = pageAt(name.trim())
      return page ? { kind: 'page', path: page } : resolve(name, from)
    }
  }
}
