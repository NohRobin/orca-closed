// Reads chosen files of one commit without a checkout, so no hook, filter or attribute runs. Unlike a
// plugin's all-or-nothing read, a link or an oversized file here spoils only the item holding it.
import { tmpdir } from 'node:os'
import { pluginGitTreeArgs } from '../../shared/plugins/installation/plugin-git-arguments'
import { PLUGIN_COMMIT_PATTERN } from '../../shared/plugins/installation/plugin-install-lockfile'
import type { WikiDocs } from '../../shared/git-sources/wiki-links'
import { gitProcessBytes } from '../plugins/installation/plugin-git-process'
import { readPluginGitCommit } from '../plugins/installation/plugin-git-repository'
import { readPluginGitBatchBlobs } from '../plugins/installation/plugin-git-tree'
import { resolveInternalGitAddress } from './git-source-address'
import { GitSourceError } from './git-source-error'
import { gitSourceErrorOf } from './git-source-failure'

const DOWNLOAD_LIMIT_BYTES = 128 * 1024 * 1024
const TREE_LIMIT_BYTES = 16 * 1024 * 1024
const WHOLE_TREE_LIMIT_BYTES = 64 * 1024 * 1024
const MAX_ENTRIES = 20_000
const TIMEOUT_MS = 120_000

export type GitSourceEntry = {
  path: string
  object: string
  /** `link` is a symlink or submodule, whose target Orca never follows. */
  kind: 'file' | 'link'
  executable: boolean
}

export type GitSourceBlob = { size: number; bytes: Buffer | null }

export type GitSourceFiles = {
  list(paths: readonly string[]): Promise<GitSourceEntry[]>
  /** The files of the whole repository whose path matches, however many others it has. One whose name
   *  isn't UTF-8 is passed over, or with `strictNames` refused. */
  listMatching(pattern: RegExp, strictNames?: boolean): Promise<GitSourceEntry[]>
  /** Contents arrive as `read` asks for them, so reading fewer at a time downloads less. */
  onDemand: boolean
  /** What the download is of, by the name Gitea's addresses use. */
  revision(): Promise<WikiDocs['revision']>
  /** Each object's bytes; null for one past `maxFileBytes`. Throws when all of them pass `maxTotalBytes`. */
  read(
    entries: readonly GitSourceEntry[],
    limits: { maxFileBytes: number; maxTotalBytes: number; allowPartial?: boolean }
  ): Promise<Map<string, GitSourceBlob>>
}

export function parseGitSourceTree(
  bytes: Buffer,
  pattern?: RegExp,
  strictNames = !pattern
): GitSourceEntry[] {
  // Code elsewhere in the repository may have names in another encoding; those can't match.
  const records = new TextDecoder('utf-8', { fatal: strictNames })
    .decode(bytes)
    .split('\0')
    .filter((record) => (pattern ? pattern.test(record) && !record.includes('\ufffd') : record))
  if (!pattern && records.length > MAX_ENTRIES) {
    throw new GitSourceError('too-large')
  }
  return records.flatMap((record): GitSourceEntry[] => {
    const match = /^(\d{6}) (tree|blob|commit) ([0-9a-f]{40})\t(.+)$/s.exec(record)
    if (!match) {
      throw new GitSourceError('failed', 'unreadable Git tree')
    }
    const [, mode, type, object, path] = match
    return type === 'tree'
      ? []
      : [
          {
            path: path!,
            object: object!,
            kind: mode === '100644' || mode === '100755' ? 'file' : 'link',
            executable: mode === '100755'
          }
        ]
  })
}

function filesOf(
  repository: string,
  commit: string,
  ref: string,
  fetchObjects: ((objects: readonly string[]) => Promise<unknown>) | undefined
): GitSourceFiles {
  const git = (args: string[], maxBytes: number, stdin?: string): Promise<Buffer> =>
    gitProcessBytes(args, {
      cwd: repository,
      timeoutMs: TIMEOUT_MS,
      maxBytes,
      ...(stdin ? { stdin } : {})
    })
  return {
    list: async (paths) =>
      parseGitSourceTree(
        await git([...pluginGitTreeArgs(commit, undefined, false), ...paths], TREE_LIMIT_BYTES)
      ),
    listMatching: async (pattern, strictNames) =>
      parseGitSourceTree(
        await git(pluginGitTreeArgs(commit, undefined, false), WHOLE_TREE_LIMIT_BYTES),
        pattern,
        strictNames
      ),
    onDemand: fetchObjects !== undefined,
    revision: async () => {
      if (PLUGIN_COMMIT_PATTERN.test(ref)) {
        return { kind: 'commit', name: ref }
      }
      const [, kind, name] = /^refs\/(heads|tags)\/(.+)$/.exec(ref) ?? []
      if (name) {
        return { kind: kind === 'heads' ? 'branch' : 'tag', name }
      }
      // A clone stands on the branch it is of, the default one included, but on no branch for a tag.
      const branch = await git(['symbolic-ref', '--quiet', '--short', 'HEAD'], 4096).then(
        (bytes) => bytes.toString('utf8').trim(),
        () => ''
      )
      return branch ? { kind: 'branch', name: branch } : { kind: 'tag', name: ref }
    },
    read: async (entries, { maxFileBytes, maxTotalBytes, allowPartial }) => {
      const objects = [...new Set(entries.map((entry) => entry.object))]
      if (objects.length === 0) {
        return new Map()
      }
      await fetchObjects?.(objects)
      const listing = `${objects.join('\n')}\n`
      const sizes = new Map(
        (
          await git(
            ['cat-file', '--batch-check=%(objectname) %(objectsize)'],
            TREE_LIMIT_BYTES,
            listing
          )
        )
          .toString('utf8')
          .trim()
          .split('\n')
          .map((line): [string, number] => {
            const [object = '', size] = line.split(' ')
            return [object, Number(size)]
          })
      )
      const wanted = objects.map((object) => ({ object, size: sizes.get(object) ?? Number.NaN }))
      if (wanted.some(({ size }) => !Number.isSafeInteger(size))) {
        throw new GitSourceError('failed', 'missing Git object')
      }
      let total = 0
      const small = wanted.filter(({ size }) => {
        if (size > maxFileBytes) {
          return false
        }
        if (total + size > maxTotalBytes) {
          if (allowPartial) {
            return false
          }
          throw new GitSourceError('too-large')
        }
        total += size
        return true
      })
      const batch = small.map(({ object, size }) => ({
        kind: 'blob' as const,
        path: '',
        object,
        size,
        executable: false
      }))
      const blobs = batch.length
        ? readPluginGitBatchBlobs(
            await git(
              ['cat-file', '--batch'],
              total + batch.length * 128,
              `${batch.map(({ object }) => object).join('\n')}\n`
            ),
            batch
          )
        : new Map<string, Buffer>()
      return new Map(
        wanted.map(({ object, size }) => [object, { size, bytes: blobs.get(object) ?? null }])
      )
    }
  }
}

/** Downloads `ref` (the default branch when empty) of a repository on the company network. */
export async function readGitSourceCommit<T>(
  source: { url: string; ref: string },
  read: (files: GitSourceFiles) => Promise<T>
): Promise<{ commit: string; value: T }> {
  try {
    const url = await resolveInternalGitAddress(source.url)
    const { protocol } = URL.parse(url) ?? {}
    return await readPluginGitCommit(
      {
        ...source,
        workingDirectory: tmpdir(),
        maxDownloadBytes: DOWNLOAD_LIMIT_BYTES,
        // A second SSH connection would ask for credentials again.
        blobless: protocol === 'https:' || protocol === 'http:',
        checkedHost: { allowHttp: protocol === 'http:' || source.url.startsWith('http:'), url }
      },
      (repository, commit, blobFetcher) =>
        read(filesOf(repository, commit, source.ref, blobFetcher?.fetchObjects))
    )
  } catch (error) {
    throw gitSourceErrorOf(error)
  }
}
