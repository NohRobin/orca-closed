import type { GitSourceParts } from '../../shared/git-sources/git-sources'
import { isWikiAddress, wikiAddressOf } from './git-source-address'
import { gitSourceErrorOf } from './git-source-failure'
import { readGitSourceCommit, type GitSourceFiles } from './git-source-files'
import { writeGitSourceSnapshot } from './git-source-snapshot'
import {
  createGitSnapshot,
  gitSnapshotFolder,
  releaseGitSnapshot,
  type StoredGitFetch
} from './git-source-store'
import { writeGitWikiSnapshot } from './git-wiki-pages'

/** Each half's own outcome; absent for a half this source doesn't use. */
export type FetchedGitSource = { repository?: StoredGitFetch; wiki?: StoredGitFetch }

/** Never throws: a failure is the half's `error`. A new snapshot stays held for the caller.
 *  `fill` answers the commit it wrote. */
async function fetchHalf(
  from: { url: string; ref: string },
  fill: (folder: string) => Promise<string>
): Promise<StoredGitFetch> {
  const at = (): string => new Date().toISOString()
  try {
    let commit = ''
    const snapshot = await createGitSnapshot(async (folder) => {
      commit = await fill(folder)
    })
    return { snapshot, commit, refreshedAt: at(), from }
  } catch (error) {
    const { code, message } = gitSourceErrorOf(error)
    return { error: { code, detail: message, at: at() } }
  }
}

/** The pages are asked for in one download, or a few at a time where that is more than Orca takes. */
async function fillWiki(
  source: { url: string; ref: string },
  write: (files: GitSourceFiles, fewAtOnce: boolean) => Promise<void>
): Promise<string> {
  let smallerHelps = false
  try {
    return (
      await readGitSourceCommit(source, (files) => {
        smallerHelps = files.onDemand
        return write(files, false)
      })
    ).commit
  } catch (error) {
    if (!smallerHelps || gitSourceErrorOf(error).code !== 'too-large') {
      throw error
    }
    return (await readGitSourceCommit(source, (files) => write(files, true))).commit
  }
}

/** Downloads what the source uses and hands it to `store`, keeping new snapshots until it's done. */
export async function downloadGitSource<T>(
  {
    url,
    ref,
    parts,
    docs,
    wiki: previous
  }: {
    url: string
    ref: string
    parts: GitSourceParts
    docs?: { folder: string }
    wiki?: StoredGitFetch
  },
  store: (fetched: FetchedGitSource) => Promise<T>
): Promise<T> {
  const [repository, wiki] = await Promise.all([
    parts.skills || parts.mcp
      ? fetchHalf(
          { url, ref },
          async (folder) =>
            (
              await readGitSourceCommit({ url, ref }, (files) =>
                writeGitSourceSnapshot(files, folder, parts)
              )
            ).commit
        )
      : undefined,
    // A branch or tag names the repository's code; the wiki has only its own default branch.
    parts.wiki
      ? fetchHalf({ url, ref }, (folder) =>
          fillWiki(docs ? { url, ref } : { url: wikiAddressOf(url), ref: '' }, (files, fewAtOnce) =>
            writeGitWikiSnapshot(files, folder, {
              url,
              fewAtOnce,
              ...(docs ? { docs } : {}),
              previousFolder: previous?.snapshot ? gitSnapshotFolder(previous.snapshot) : undefined
            })
          )
        )
      : undefined
  ])
  try {
    return await store({ ...(repository ? { repository } : {}), ...(wiki ? { wiki } : {}) })
  } finally {
    for (const half of [repository, wiki]) {
      if (half?.snapshot) {
        releaseGitSnapshot(half.snapshot)
      }
    }
  }
}

/** What an address asks for: a wiki's own address has nothing but the wiki. */
export const partsForAddress = (url: string, parts: GitSourceParts): GitSourceParts =>
  isWikiAddress(url) ? { skills: false, mcp: false, wiki: true } : parts
