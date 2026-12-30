// A Gitea wiki is a Git repository of Markdown files; one download keeps its pages in one file.
import { readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import type {
  GitSourceLeftOut,
  GitSourceLeftOuts,
  GitSourceWikiChanges
} from '../../shared/git-sources/git-sources'
import type { GitWikiHit } from '../../shared/git-sources/git-wiki'
import { wikiFrontMatter, type WikiFrontMatter } from '../../shared/git-sources/wiki-front-matter'
import { wikiHomeName, type WikiDocs } from '../../shared/git-sources/wiki-links'
import { wikiPageHeading, wikiShownText } from '../../shared/git-sources/wiki-shown-text'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import { GitSourceError } from './git-source-error'
import { writeWikiImages } from './git-wiki-images'
import type { GitSourceEntry, GitSourceFiles } from './git-source-files'

const MAX_PAGES = 2_000
const MAX_PAGE_BYTES = 1024 * 1024
const MAX_TOTAL_BYTES = 20 * 1024 * 1024
const FEW_PAGES_AT_ONCE = 20
const MAX_CHANGE_NAMES = 50
const MAX_LEFT_OUT_NAMES = 200
const LAYOUT_PAGE = /^_(?:sidebar|footer)\.md$/i
const DASH_MARKER = '.-'
const PAGE_OR_IMAGE = /\.(?:md|png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i

export type GitWikiPage = {
  path: string
  title: string
  /** What a reader sees of it, at the offsets of its source. */
  text: string
  /** As written, when that differs. */
  source?: string
  /** What the page calls itself. */
  heading?: string
  /** What its front matter says of it; the vectors of a search by meaning don't hold this. */
  about?: WikiFrontMatter
}

function readPage({ path, title, text: source }: GitWikiPage): GitWikiPage {
  const text = wikiShownText(source)
  const heading = wikiPageHeading(source, text)
  const about = wikiFrontMatter(source)
  return {
    path,
    title,
    text,
    ...(text === source ? {} : { source }),
    ...(heading ? { heading } : {}),
    ...(Object.keys(about).length > 0 ? { about } : {})
  }
}

const MAX_SHOWN_SUMMARY = 200
const MAX_SHOWN_TAGS = 8

/** What a search shows of a found page, however it was found. */
export function gitWikiHitPage({
  title,
  heading,
  about
}: GitWikiPage): Pick<GitWikiHit, 'title' | 'heading' | 'summary' | 'tags'> {
  const summary = about?.summary ?? about?.description
  return {
    title,
    ...(heading ? { heading } : {}),
    ...(summary
      ? {
          summary:
            summary.length > MAX_SHOWN_SUMMARY ? `${summary.slice(0, MAX_SHOWN_SUMMARY)}…` : summary
        }
      : {}),
    ...(about?.tags ? { tags: about.tags.slice(0, MAX_SHOWN_TAGS) } : {})
  }
}

export const wikiPageSource = ({ source, text }: GitWikiPage): string => source ?? text

/** Gitea's page name for a file: `-` stands for a space unless the name ends in its dash marker. */
export function giteaWikiTitle(path: string): string {
  return path
    .replace(/\.md$/i, '')
    .split('/')
    .map((segment) => {
      const spaced = segment.endsWith(DASH_MARKER)
        ? segment.slice(0, -DASH_MARKER.length)
        : segment.replaceAll('-', ' ')
      try {
        return decodeURIComponent(spaced.replaceAll('+', ' '))
      } catch {
        return spaced
      }
    })
    .join('/')
}

/** A page's text with LF line ends; Korean Windows editors may still save CP949. */
function pageText(bytes: Buffer): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('euc-kr').decode(bytes)
  }
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

type Listed = { tree: GitSourceEntry[]; pages: GitSourceEntry[]; docs?: WikiDocs }

async function listWiki(files: GitSourceFiles): Promise<Listed> {
  const tree = await files.listMatching(PAGE_OR_IMAGE, true)
  const pages = tree.filter(
    ({ path, kind }) =>
      kind === 'file' && /\.md$/i.test(path) && !LAYOUT_PAGE.test(posix.basename(path))
  )
  return { tree, pages }
}

/** Only Markdown files and pictures of the repository, whose code may be far more than Orca lists. */
async function listDocs(files: GitSourceFiles, folder: string): Promise<Listed> {
  const tree = await files.listMatching(PAGE_OR_IMAGE)
  const inFolder = folder ? `${folder}/` : ''
  const pages = tree.filter(
    ({ path, kind }) =>
      kind === 'file' && /\.md$/i.test(path) && path.normalize('NFC').startsWith(inFolder)
  )
  if (pages.length === 0) {
    throw new GitSourceError('docs-missing', folder)
  }
  return { tree, pages, docs: { folder, revision: await files.revision() } }
}

/** `learn/state.md` of the folder `docs` for `docs/learn/state.md`, its name as it is. */
const docsTitle = (path: string, folder: string): string =>
  path
    .normalize('NFC')
    .slice(folder ? folder.length + 1 : 0)
    .replace(/\.md$/i, '')

function leftOuts(
  pages: readonly GitSourceLeftOut[],
  images: readonly GitSourceLeftOut[]
): GitSourceLeftOuts | null {
  return pages.length + images.length > 0
    ? {
        pages: pages.length,
        oversizedPages: pages.filter(({ reason }) => reason === 'file-size').length,
        images: images.length,
        files: [...pages, ...images].slice(0, MAX_LEFT_OUT_NAMES)
      }
    : null
}

/** The page a wiki or a documents folder opens with, then the ones nearest the top, each folder by
 *  name: which pages fit depends on the wiki alone, never on the refresh. */
function inOrderOfNeed(
  pages: readonly GitSourceEntry[],
  isHome: (page: GitSourceEntry) => boolean
): GitSourceEntry[] {
  const place = (page: GitSourceEntry): number => (isHome(page) ? 0 : page.path.split('/').length)
  return pages
    .map((page) => ({ page, place: place(page) }))
    .sort((a, b) => a.place - b.place)
    .map(({ page }) => page)
}

/** The bytes of the pages that fit, by path, and why each other one is missing. */
async function readPages(
  files: GitSourceFiles,
  wanted: readonly GitSourceEntry[],
  isHome: (page: GitSourceEntry) => boolean,
  atOnce: number
): Promise<{ bytes: Map<string, Buffer>; missing: Map<string, GitSourceLeftOut['reason']> }> {
  const bytes = new Map<string, Buffer>()
  const missing = new Map<string, GitSourceLeftOut['reason']>()
  let remaining = MAX_TOTAL_BYTES
  let full = false
  for (let at = 0; at < wanted.length && bytes.size < MAX_PAGES && !full;) {
    const turn = wanted.slice(at, at + Math.min(atOnce, MAX_PAGES - bytes.size))
    at += turn.length
    const read = (pages: readonly GitSourceEntry[], maxFileBytes: number) =>
      files.read(pages, { maxFileBytes, maxTotalBytes: remaining, allowPartial: true })
    const blobs = await read(turn, MAX_PAGE_BYTES)
    // Home counts toward the total only; its contents are here already.
    const bigHomes = turn.filter(
      (page) => isHome(page) && blobs.get(page.object)!.size > MAX_PAGE_BYTES
    )
    for (const [object, blob] of await read(bigHomes, MAX_TOTAL_BYTES)) {
      blobs.set(object, blob)
    }
    // Git gives files with the same content once, but each is a page of its own here.
    for (const { path, object } of turn) {
      const blob = blobs.get(object)!
      if (!blob.bytes && blob.size > MAX_PAGE_BYTES) {
        missing.set(path, 'file-size')
      } else if (blob.bytes && blob.size <= remaining) {
        bytes.set(path, blob.bytes)
        remaining -= blob.size
      } else {
        full = true
        break
      }
    }
  }
  for (const { path } of wanted) {
    if (!bytes.has(path) && !missing.has(path)) {
      missing.set(path, 'limit')
    }
  }
  return { bytes, missing }
}

export async function writeGitWikiSnapshot(
  files: GitSourceFiles,
  folder: string,
  source: {
    url: string
    docs?: { folder: string }
    previousFolder?: string
    /** Downloads pages a few at a time and stops once no more fit, for a wiki too large to ask for whole. */
    fewAtOnce?: boolean
  }
): Promise<void> {
  const {
    tree,
    pages: listed,
    docs
  } = source.docs ? await listDocs(files, source.docs.folder) : await listWiki(files)
  const titleOf = ({ path }: GitSourceEntry): string =>
    docs ? docsTitle(path, docs.folder) : giteaWikiTitle(path)
  const isHome = (page: GitSourceEntry): boolean =>
    titleOf(page).toLowerCase() === wikiHomeName({ docs })
  const { bytes, missing } = await readPages(
    files,
    inOrderOfNeed(listed, isHome),
    isHome,
    source.fewAtOnce ? FEW_PAGES_AT_ONCE : MAX_PAGES
  )
  const pages = listed.flatMap((page): GitWikiPage[] => {
    const content = bytes.get(page.path)
    return content ? [{ path: page.path, title: titleOf(page), text: pageText(content) }] : []
  })
  const origin = { url: source.url, ...(docs ? { docs } : {}) }
  const images = await writeWikiImages(
    files,
    folder,
    source.previousFolder,
    origin,
    pages,
    tree
  ).catch(() => [])
  const leftOut = leftOuts(
    listed.flatMap(({ path }) => {
      const reason = missing.get(path)
      return reason ? [{ path, reason }] : []
    }),
    images
  )
  await writeSkillStateFile(join(folder, 'wiki.json'), {
    pages,
    ...(docs ? { docs } : {}),
    ...(leftOut ? { leftOut, withoutRoom: [...missing.keys()] } : {})
  })
}

export type GitWikiDownload = {
  pages: GitWikiPage[]
  /** Absent for a repository's wiki. */
  docs?: WikiDocs
  leftOut?: GitSourceLeftOuts
  /** Every page left out; `leftOut` names only some. */
  withoutRoom?: string[]
}

const read = new Map<string, Promise<GitWikiDownload>>()
const READS_KEPT = 8

/** A snapshot never changes once written, so it is read once while it's in use. */
export function readGitWikiDownload(folder: string): Promise<GitWikiDownload> {
  const known = read.get(folder)
  if (known) {
    return known
  }
  const download = readFile(join(folder, 'wiki.json'), 'utf8').then((text) => {
    const wiki: GitWikiDownload = JSON.parse(text)
    return { ...wiki, pages: wiki.pages.map(readPage) }
  })
  read.set(folder, download)
  download.catch(() => read.delete(folder))
  if (read.size > READS_KEPT) {
    read.delete(read.keys().next().value!)
  }
  return download
}

export const readGitWikiSnapshot = async (folder: string): Promise<GitWikiPage[]> =>
  (await readGitWikiDownload(folder)).pages

export function gitWikiChanges(
  { pages: before }: Pick<GitWikiDownload, 'pages'>,
  { pages: after, withoutRoom }: Pick<GitWikiDownload, 'pages' | 'withoutRoom'>
): GitSourceWikiChanges {
  // Still in the wiki, only without room here now.
  const noRoom = new Set(withoutRoom)
  const old = new Map(before.map((page) => [page.path, wikiPageSource(page)]))
  const now = new Set(after.map(({ path }) => path))
  const named = (pages: readonly GitWikiPage[]) => ({
    count: pages.length,
    names: pages.slice(0, MAX_CHANGE_NAMES).map(({ title }) => title)
  })
  return {
    added: named(after.filter(({ path }) => !old.has(path))),
    changed: named(
      after.filter((page) => old.has(page.path) && old.get(page.path) !== wikiPageSource(page))
    ),
    removed: named(before.filter(({ path }) => !now.has(path) && !noRoom.has(path)))
  }
}
