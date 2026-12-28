// Where a link written in a wiki page leads. The host asks to learn which pages are related, and the
// app to open them, so both read a link the way Gitea 28 does: names start at the wiki's root, `-` is a
// space, and `/wiki/raw/…` is a file.

type WikiPageName = { path: string; title: string }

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
  imagePath(address: string): string | null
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

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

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

/** `http://host/team/docs/wiki`, or null for a repository registered by an SSH address. */
export function wikiWebAddress(repositoryUrl: string): string | null {
  const url = URL.parse(repositoryUrl)
  return url && /^https?:$/.test(url.protocol)
    ? `${url.origin}${url.pathname.replace(/\/+$/, '').replace(/(?:\.wiki)?\.git$/i, '')}/wiki`
    : null
}

const encodedPath = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

/** The page's address in Gitea, or the wiki's own when Gitea can't show the page. */
export function wikiPageWebAddress(repositoryUrl: string, path: string): string | null {
  const wiki = wikiWebAddress(repositoryUrl)
  // Gitea answers 404 for a page in a real folder; one it made itself has `%2F` in its file name.
  if (!wiki || path.includes('/')) {
    return wiki
  }
  const file = path.replace(/\.md$/i, '')
  const name = decoded(file.replaceAll('+', ' '))
  const webName = file.endsWith('.-') ? name : name.replaceAll(' ', '-')
  return `${wiki}/${encodeURIComponent(webName).replaceAll('%20', '+')}`
}

export function wikiFileWebAddress(repositoryUrl: string, path: string): string | null {
  const wiki = wikiWebAddress(repositoryUrl)
  return wiki && `${wiki}/raw/${encodedPath(path)}`
}

export function wikiLinks(pages: readonly WikiPageName[], repositoryUrl: string): WikiLinks {
  const byPath = new Map(pages.map(({ path }) => [path.normalize('NFC'), path]))
  const byName = new Map<string, string>()
  for (const { path, title } of pages) {
    const key = nameKey(title)
    if (!byName.has(key)) {
      byName.set(key, path)
    }
  }
  const wiki = URL.parse(wikiWebAddress(repositoryUrl) ?? '')

  const pageAt = (path: string): string | undefined =>
    byPath.get(path.normalize('NFC')) ?? byName.get(nameKey(path))

  const inWiki = (address: string, from: WikiPageName, fromRoot = false): WikiLinkTarget => {
    const [, written = '', fragment] = /^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/s.exec(address) ?? []
    const segments = written.split('/')
    if (segments[0] === 'raw' && fromRoot) {
      const path = normalizedPath(segments.slice(1).map(decoded))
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
      return wiki && url.origin === wiki.origin && url.pathname.startsWith(`${wiki.pathname}/`)
        ? inWiki(url.pathname.slice(wiki.pathname.length + 1) + url.hash, from, true)
        : { kind: 'web', url: url.href }
    }
    if (address.startsWith('/')) {
      const own = wiki && `${wiki.pathname}/`
      return own && address.startsWith(own)
        ? inWiki(address.slice(own.length), from, true)
        : inWiki(address.slice(1), from, true)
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
      const raw = wiki ? `${wiki.pathname}/raw/` : null
      let path = address.split(/[?#]/, 1)[0]!
      if (SCHEME.test(address)) {
        const url = URL.parse(address)
        if (!url || !raw || url.origin !== wiki?.origin || url.username || url.password) {
          return null
        }
        // Inspect the original path: URL parsing strips dot segments before validation.
        path = path.replace(/^https?:\/\/[^/]+/i, '')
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
