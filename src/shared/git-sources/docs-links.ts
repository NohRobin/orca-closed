// Links in the Markdown files of an ordinary repository, read as Gitea reads them there: from the
// folder of the file they're in, with every file name exactly as written.
import type { WikiDocs, WikiLinks, WikiLinkTarget, WikiPageName } from './wiki-links'

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const README = /(?:^|\/)readme\.md$/i
// eslint-disable-next-line no-control-regex -- URL parsers drop these, hiding what follows.
const UNSAFE = /[\\\u0000-\u001f\u007f]/

const encoded = (path: string): string => path.split('/').map(encodeURIComponent).join('/')
const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))

export function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** One spelling of a web path, however much of it was written encoded. */
export const canonicalPath = (path: string): string =>
  path
    .split('/')
    .map((segment) => encodeURIComponent(decoded(segment)))
    .join('/')

export function repositoryWebAddress(repositoryUrl: string): string | null {
  const url = URL.parse(repositoryUrl)
  return url && /^https?:$/.test(url.protocol)
    ? `${url.origin}${url.pathname.replace(/\/+$/, '').replace(/(?:\.wiki)?\.git$/i, '')}`
    : null
}

/** A file or folder of the downloaded branch in Gitea; an empty path is the repository's top. */
export function docsWebAddress(
  repositoryUrl: string,
  { revision: { kind, name } }: WikiDocs,
  path: string
): string | null {
  const repository = repositoryWebAddress(repositoryUrl)
  return (
    repository && `${repository}/src/${kind}/${encoded(name)}${path ? `/${encoded(path)}` : ''}`
  )
}

/** A path below the repository's top, or null when it leaves it. */
function repositoryPath(folder: string, address: string): string | null {
  const path: string[] = folder ? folder.split('/') : []
  // Decoded once, before `..` is looked for, so `%2e%2e%2f` can't leave the repository either.
  for (const segment of address.split('/').flatMap((part) => decoded(part).split('/'))) {
    if (UNSAFE.test(segment) || (segment === '..' && path.pop() === undefined)) {
      return null
    }
    if (segment && segment !== '.' && segment !== '..') {
      path.push(segment)
    }
  }
  return path.join('/')
}

export function docsLinks(
  pages: readonly WikiPageName[],
  repositoryUrl: string,
  docs: WikiDocs
): WikiLinks {
  const byPath = new Map(pages.map(({ path }) => [path.normalize('NFC'), path]))
  const readmes = new Map(
    pages
      .filter(({ path }) => README.test(path))
      .map(({ path }) => [folderOf(path).normalize('NFC'), path])
  )
  const repository = URL.parse(repositoryWebAddress(repositoryUrl) ?? '')
  // The addresses Gitea shows a file of this branch at.
  const own = ['src', 'raw', 'media'].map(
    (view) =>
      `${canonicalPath(repository?.pathname ?? '')}/${view}/${docs.revision.kind}/${encoded(docs.revision.name)}/`
  )

  /** Where in the repository an address leads: `path`, or another site, or nowhere it may go. */
  const locate = (
    href: string,
    from: WikiPageName
  ): { path: string; fragment: string } | { web: string } | null => {
    const address = href.trim()
    if (!address || address.startsWith('//') || UNSAFE.test(address)) {
      return null
    }
    const [, written = '', fragment = ''] = /^([^?#]*)(?:\?[^#]*)?(?:#(.*))?$/s.exec(address) ?? []
    let path = canonicalPath(written)
    if (SCHEME.test(address)) {
      const url = URL.parse(address)
      if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) {
        return null
      }
      if (url.origin !== repository?.origin) {
        return { web: url.href }
      }
      // As written: URL parsing would have resolved `..` before it's checked.
      path = canonicalPath(written.replace(/^https?:\/\/[^/]*/i, ''))
      if (!own.some((prefix) => path.startsWith(prefix))) {
        return { web: url.href }
      }
    }
    const prefix = repository && own.find((one) => path.startsWith(one))
    const inside =
      prefix || path.startsWith('/')
        ? repositoryPath('', path.slice(prefix?.length ?? 1))
        : repositoryPath(folderOf(from.path), path)
    return inside === null ? null : { path: inside, fragment }
  }

  const resolve = (href: string, from: WikiPageName): WikiLinkTarget => {
    if (href.trim().startsWith('#')) {
      return { kind: 'anchor', anchor: decoded(href.trim().slice(1)) }
    }
    const place = locate(href, from)
    if (!place) {
      return { kind: 'blocked' }
    }
    if ('web' in place) {
      return { kind: 'web', url: place.web }
    }
    const key = place.path.normalize('NFC')
    const page = byPath.get(key) ?? readmes.get(key) ?? byPath.get(`${key}.md`)
    if (page) {
      const anchor = decoded(place.fragment)
      return { kind: 'page', path: page, ...(anchor ? { anchor } : {}) }
    }
    // Code, a folder without a README, or a page outside the chosen folder.
    const web = docsWebAddress(repositoryUrl, docs, place.path)
    return web
      ? { kind: 'web', url: new URL(place.fragment ? `#${place.fragment}` : '', web).href }
      : { kind: 'missing' }
  }

  return {
    resolve,
    resolveName: resolve,
    imagePath: (href, from) => {
      const place = locate(href, from)
      return place && 'path' in place ? place.path || null : null
    }
  }
}
