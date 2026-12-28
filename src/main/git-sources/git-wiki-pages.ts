// A Gitea wiki is a Git repository of Markdown files; one download keeps its pages in one file.
import { readFile } from 'node:fs/promises'
import { join, posix } from 'node:path'
import type {
  GitSourceLeftOut,
  GitSourceLeftOuts,
  GitSourceWikiChanges
} from '../../shared/git-sources/git-sources'
import type { WikiDocs } from '../../shared/git-sources/wiki-links'
import { wikiPageHeading, wikiShownText } from '../../shared/git-sources/wiki-shown-text'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import { GitSourceError } from './git-source-error'
import { writeWikiImages } from './git-wiki-images'
import type { GitSourceEntry, GitSourceFiles } from './git-source-files'

const MAX_PAGES = 2_000
const MAX_PAGE_BYTES = 1024 * 1024
const MAX_TOTAL_BYTES = 20 * 1024 * 1024
const MAX_CHANGE_NAMES = 50
const MAX_LEFT_OUT_NAMES = 200
const LAYOUT_PAGE = /^_(?:sidebar|footer)\.md$/i
const DASH_MARKER = '.-'

export type GitWikiPage = {
  path: string
  title: string
  /** What a reader sees of it, at the offsets of its source. */
  text: string
  /** As written, when that differs. */
  source?: string
  /** What the page calls itself. */
  heading?: string
}

function readPage({ path, title, text: source }: GitWikiPage): GitWikiPage {
  const text = wikiShownText(source)
  const heading = wikiPageHeading(source, text)
  return {
    path,
    title,
    text,
    ...(text === source ? {} : { source }),
    ...(heading ? { heading } : {})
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

const depthOf = ({ path }: GitSourceEntry): number => path.split('/').length

async function listWiki(files: GitSourceFiles): Promise<Listed> {
  const tree = await files.list([])
  const pages = tree.filter(
    ({ path, kind }) =>
      kind === 'file' && /\.md$/i.test(path) && !LAYOUT_PAGE.test(posix.basename(path))
  )
  if (pages.length > MAX_PAGES) {
    throw new GitSourceError('too-large')
  }
  return { tree, pages }
}

/** Only Markdown files and pictures of the repository, whose code may be far more than Orca lists. */
async function listDocs(files: GitSourceFiles, folder: string): Promise<Listed> {
  const tree = await files.listMatching(/\.(?:md|png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i)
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

function leftOuts(files: readonly GitSourceLeftOut[], pages: number): GitSourceLeftOuts | null {
  return files.length > 0
    ? { pages, images: files.length - pages, files: files.slice(0, MAX_LEFT_OUT_NAMES) }
    : null
}

export async function writeGitWikiSnapshot(
  files: GitSourceFiles,
  folder: string,
  source: { url: string; docs?: { folder: string }; previousFolder?: string }
): Promise<void> {
  const {
    tree,
    pages: listed,
    docs
  } = source.docs ? await listDocs(files, source.docs.folder) : await listWiki(files)
  // The pages nearest the top first, so those are the ones that fit.
  const wanted = docs ? listed.toSorted((a, b) => depthOf(a) - depthOf(b)) : listed
  const chosen = wanted.slice(0, MAX_PAGES)
  const blobs = await files.read(chosen, {
    maxFileBytes: MAX_PAGE_BYTES,
    maxTotalBytes: MAX_TOTAL_BYTES,
    allowPartial: docs !== undefined
  })
  // Git gives files with the same content once, but each is a page of its own here.
  const fitting = new Set<string>()
  let remaining = MAX_TOTAL_BYTES
  for (const { path, object } of chosen) {
    const { bytes, size = 0 } = blobs.get(object) ?? {}
    if (bytes && size <= remaining) {
      fitting.add(path)
      remaining -= size
    } else if (bytes && !docs) {
      throw new GitSourceError('too-large')
    }
  }
  const missing: GitSourceLeftOut[] = []
  const pages = listed.flatMap(({ path, object }): GitWikiPage[] => {
    const blob = blobs.get(object)
    if (!blob?.bytes || !fitting.has(path)) {
      missing.push({ path, reason: blob && blob.size > MAX_PAGE_BYTES ? 'file-size' : 'limit' })
      return []
    }
    const title = docs ? docsTitle(path, docs.folder) : giteaWikiTitle(path)
    return [{ path, title, text: pageText(blob.bytes) }]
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
  const leftOut = leftOuts([...missing, ...images], missing.length)
  await writeSkillStateFile(join(folder, 'wiki.json'), {
    pages,
    ...(docs ? { docs } : {}),
    ...(leftOut ? { leftOut } : {})
  })
}

export type GitWikiDownload = {
  pages: GitWikiPage[]
  /** Absent for a repository's wiki. */
  docs?: WikiDocs
  leftOut?: GitSourceLeftOuts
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
  before: readonly GitWikiPage[],
  after: readonly GitWikiPage[]
): GitSourceWikiChanges {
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
    removed: named(before.filter(({ path }) => !now.has(path)))
  }
}
