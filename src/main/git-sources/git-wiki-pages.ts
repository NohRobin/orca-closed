// A Gitea wiki is a Git repository of Markdown files; one download keeps its pages in one file.
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { GitSourceWikiChanges } from '../../shared/git-sources/git-sources'
import { wikiPageHeading, wikiShownText } from '../../shared/git-sources/wiki-shown-text'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import { GitSourceError } from './git-source-error'
import { writeWikiImages } from './git-wiki-images'
import type { GitSourceFiles } from './git-source-files'

const MAX_PAGES = 2_000
const MAX_PAGE_BYTES = 1024 * 1024
const MAX_TOTAL_BYTES = 20 * 1024 * 1024
const MAX_CHANGE_NAMES = 50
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

export async function writeGitWikiSnapshot(
  files: GitSourceFiles,
  folder: string,
  options?: { url: string; previousFolder?: string }
): Promise<void> {
  const tree = await files.list([])
  const entries = tree.filter(
    ({ path, kind }) => kind === 'file' && /\.md$/i.test(path) && !LAYOUT_PAGE.test(basename(path))
  )
  if (entries.length > MAX_PAGES) {
    throw new GitSourceError('too-large')
  }
  const blobs = await files.read(entries, {
    maxFileBytes: MAX_PAGE_BYTES,
    maxTotalBytes: MAX_TOTAL_BYTES
  })
  const pages = entries.flatMap(({ path, object }): GitWikiPage[] => {
    const bytes = blobs.get(object)?.bytes
    return bytes ? [{ path, title: giteaWikiTitle(path), text: pageText(bytes) }] : []
  })
  await writeSkillStateFile(join(folder, 'wiki.json'), { pages })
  if (options) {
    await writeWikiImages(files, folder, options.previousFolder, options.url, pages, tree).catch(
      () => undefined
    )
  }
}

const read = new Map<string, Promise<GitWikiPage[]>>()
const READS_KEPT = 8

/** A snapshot never changes once written, so its pages are read once while it's in use. */
export function readGitWikiSnapshot(folder: string): Promise<GitWikiPage[]> {
  const known = read.get(folder)
  if (known) {
    return known
  }
  const pages = readFile(join(folder, 'wiki.json'), 'utf8').then((text) => {
    const wiki: { pages: GitWikiPage[] } = JSON.parse(text)
    return wiki.pages.map(readPage)
  })
  read.set(folder, pages)
  pages.catch(() => read.delete(folder))
  if (read.size > READS_KEPT) {
    read.delete(read.keys().next().value!)
  }
  return pages
}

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
