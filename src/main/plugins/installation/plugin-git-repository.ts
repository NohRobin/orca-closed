import { mkdir, mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  isAllowedPluginGitUrl,
  PLUGIN_COMMIT_PATTERN
} from '../../../shared/plugins/installation/plugin-install-lockfile'
import {
  pluginGitConfigArgs,
  pluginGitDefaultBranchArgs,
  pluginGitFetchBlobsUpToArgs,
  pluginGitFetchRevisionArgs,
  pluginGitInitArgs,
  PLUGIN_GIT_FETCH_OBJECTS_ARGS,
  pluginGitResolveUrlArgs,
  pluginGitSupportsBlobFetch
} from '../../../shared/plugins/installation/plugin-git-arguments'
import { isSafePluginGitRef } from '../../../shared/plugins/installation/plugin-git-install-input'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import { readGitCommandFailureText } from '../../../shared/git/commands/git-command-failure-text'
import { isMissingRemoteRefGitError } from '../../../shared/git/refs/git-missing-remote-ref'
import { MAX_PLUGIN_TOTAL_BYTES } from '../artifacts/plugin-content-hash'
import { materializePluginGitTree, type PluginGitObjectFetcher } from './plugin-git-tree'
import { gitProcessBytes, runPluginGit } from './plugin-git-process'
import { runPluginGitDownload, type PluginGitServer } from './plugin-git-download'
import { checkPluginGitHost, type CheckedPluginGitHost } from './plugin-git-host'
import { directoryBytes } from './plugin-git-directory-bytes'
import { PLUGIN_GIT_CLONE_TEMP_PREFIX } from './plugin-git-temp-sweep'

// Why headroom over the tree cap: a depth-1 pack of incompressible files carries per-object overhead.
export const PLUGIN_GIT_DOWNLOAD_MAX_BYTES = MAX_PLUGIN_TOTAL_BYTES + 16 * 1024 * 1024
const DOWNLOAD_POLL_MS = 200
const SHA1_COMMIT_PATTERN = /^[0-9a-f]{40}$/

export const PLUGIN_GIT_DOWNLOAD_TOO_LARGE = 'plugin repository exceeds the download size limit'

/** Git has no client-side fetch size limit, so poll the pack landing on disk and stop it.
 *  The cap is approximate: a fast link can overshoot by one poll interval of transfer. */
async function runBoundedDownload(
  server: PluginGitServer,
  args: readonly string[],
  maxBytes: number,
  stdin?: string
): Promise<void> {
  const repository = server.cwd
  const controller = new AbortController()
  let exceeded = false
  let measuring = false
  const timer = setInterval(() => {
    if (measuring) {
      return
    }
    measuring = true
    void directoryBytes(repository)
      .then((bytes) => {
        if (bytes > maxBytes && !controller.signal.aborted) {
          exceeded = true
          controller.abort()
        }
      })
      .finally(() => {
        measuring = false
      })
  }, DOWNLOAD_POLL_MS)
  try {
    await runPluginGitDownload(server, args, { signal: controller.signal, stdin })
  } catch (error) {
    if (exceeded) {
      throw new Error(PLUGIN_GIT_DOWNLOAD_TOO_LARGE)
    }
    throw error
  } finally {
    clearInterval(timer)
  }
  if ((await directoryBytes(repository)) > maxBytes) {
    throw new Error(PLUGIN_GIT_DOWNLOAD_TOO_LARGE)
  }
}

let blobFetchSupport: Promise<boolean> | undefined
export function gitSupportsBlobFetch(): Promise<boolean> {
  blobFetchSupport ??= runPluginGit(['version'], tmpdir()).then(
    pluginGitSupportsBlobFetch,
    () => false
  )
  return blobFetchSupport
}

/** Whether Git downloads `url` over HTTP(S), not SSH, once the user's insteadOf rewrites apply. */
export async function pluginGitUrlResolvesToHttp(url: string): Promise<boolean> {
  const resolved = await runPluginGit(pluginGitResolveUrlArgs(url), tmpdir())
  return /^https?:$/.test(URL.parse(resolved)?.protocol ?? '')
}

/** Thrown from a blobless read, or for a blob download the server refuses, to redo the read from a full download. */
export class PluginGitFullDownloadRequired extends Error {
  constructor(options?: ErrorOptions) {
    super('plugin Git read needs a full download', options)
  }
}

export type PluginGitDownloaded = {
  /** What was fetched: a commit, a full ref, or HEAD for the default branch. */
  revision: string
  /** The server's name for its default branch; null when it names none. */
  defaultBranch(): Promise<string | null>
}

type PluginGitCommitReader<T> = (
  repository: string,
  commit: string,
  blobFetcher: PluginGitObjectFetcher | undefined,
  downloaded: PluginGitDownloaded
) => Promise<T>

/** Downloads one ref without a checkout, hands the exact commit to `read`, then deletes it.
 *  `blobless` leaves blobs on the remote until `read` asks for them through `blobFetcher`,
 *  which is absent when the download is not blobless (also when Git is too old for blob fetches). */
export async function readPluginGitCommit<T>(
  input: {
    url: string
    ref: string
    maxDownloadBytes: number
    blobless?: boolean
    /** Set once the caller has checked the host the address resolves to; it is checked here otherwise. */
    checkedHost?: CheckedPluginGitHost
  },
  read: PluginGitCommitReader<T>
): Promise<{ commit: string; value: T }> {
  if (!isAllowedPluginGitUrl(input.url)) {
    throw new Error('plugin Git URL must use HTTPS, HTTP or SSH')
  }
  const checkedHost = input.checkedHost ?? (await checkPluginGitHost(input.url))
  const ref = input.ref.trim()
  if (PLUGIN_COMMIT_PATTERN.test(ref) && !SHA1_COMMIT_PATTERN.test(ref)) {
    throw new Error('SHA-256 plugin repositories are not supported')
  }
  // Why: a full ref is fetched as a refspec, where `:` or `*` would map or match other refs.
  if (ref.startsWith('refs/') && !isSafePluginGitRef(ref)) {
    throw new Error('invalid plugin Git ref')
  }
  if (input.blobless && (await gitSupportsBlobFetch())) {
    try {
      return await readPluginGitCommitOnce({ ...input, checkedHost, ref }, read, true)
    } catch (error) {
      // Why: a server can accept a blobless clone yet refuse fetching blobs by id or by size,
      // and a read can need more blobs than it may fetch one round at a time.
      if (!(error instanceof PluginGitFullDownloadRequired)) {
        throw error
      }
    }
  }
  return readPluginGitCommitOnce({ ...input, checkedHost, ref }, read, false)
}

async function readPluginGitCommitOnce<T>(
  input: {
    url: string
    ref: string
    maxDownloadBytes: number
    checkedHost: CheckedPluginGitHost
  },
  read: PluginGitCommitReader<T>,
  blobless: boolean
): Promise<{ commit: string; value: T }> {
  const { ref } = input
  const exactCommit = PLUGIN_COMMIT_PATTERN.test(ref)
  const temporaryRoot = await mkdtemp(join(tmpdir(), PLUGIN_GIT_CLONE_TEMP_PREFIX))
  const repository = join(temporaryRoot, 'repository')
  const hooks = join(temporaryRoot, 'no-hooks')
  const server: PluginGitServer = {
    checkedHost: input.checkedHost,
    remote: 'origin',
    cwd: repository,
    emptyHooksPath: hooks
  }
  // Every download has the first one's cap: the poller measures the whole repository, so it bounds the total.
  const download = (args: readonly string[], stdin?: string): Promise<void> =>
    runBoundedDownload(server, args, input.maxDownloadBytes, stdin)
  // Why only refusals a full download avoids: a transport, auth, timeout or size failure would fail
  // a full download too, and retrying it would repeat credential prompts and timeouts.
  const downloadOrRequireFull =
    (refusal: RegExp) =>
    (args: readonly string[], stdin?: string): Promise<void> =>
      download(args, stdin).catch((error: unknown) => {
        throw refusal.test(readGitCommandFailureText(error))
          ? new PluginGitFullDownloadRequired({ cause: error })
          : error
      })
  // Why only filter refusals: a server that refuses the filter falls back to a full download, while
  // one that will not serve the ref refuses the full download the same way, so it fails at once.
  const firstDownload = blobless ? downloadOrRequireFull(FILTER_REFUSAL) : download
  const downloadBlobs = downloadOrRequireFull(BLOB_FETCH_REFUSAL)
  try {
    await mkdir(hooks)
    await mkdir(repository)
    // Why its own branch name: settings can depend on the branch HEAD names, so it stays put.
    await runPluginGit(
      [...pluginGitConfigArgs(hooks), ...pluginGitInitArgs(repository, 'orca-download')],
      temporaryRoot
    )
    await runPluginGit(['remote', 'add', 'origin', input.url.trim()], repository)
    const revision = await fetchFirstRevision(ref, (one) =>
      firstDownload(pluginGitFetchRevisionArgs(one, blobless))
    )
    const commit = await runPluginGit(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'], repository)
    if (!SHA1_COMMIT_PATTERN.test(commit)) {
      throw new Error(
        PLUGIN_COMMIT_PATTERN.test(commit)
          ? 'SHA-256 plugin repositories are not supported'
          : 'Git resolved an invalid commit identity'
      )
    }
    if (exactCommit && commit !== ref) {
      throw new Error('Git fetched a different commit than requested')
    }
    const blobFetcher = blobless ? createBlobFetcher(repository, commit, downloadBlobs) : undefined
    const value = await read(repository, commit, blobFetcher, {
      revision,
      defaultBranch: async () =>
        /^ref: refs\/heads\/(.+)\tHEAD$/m.exec(
          await runPluginGitDownload(server, pluginGitDefaultBranchArgs())
        )?.[1] ?? null
    })
    return { commit, value }
  } finally {
    await removeTree(temporaryRoot)
  }
}

/** Fetches the default branch, a commit, a full ref, or a short name: a branch before a tag, as
 *  `clone --branch` takes it. Returns which one it was. */
async function fetchFirstRevision(
  ref: string,
  fetchRevision: (revision: string) => Promise<void>
): Promise<string> {
  if (!ref || ref.startsWith('refs/') || PLUGIN_COMMIT_PATTERN.test(ref)) {
    const revision = ref || 'HEAD'
    await fetchRevision(revision)
    return revision
  }
  const branch = `refs/heads/${ref}`
  try {
    await fetchRevision(branch)
    return branch
  } catch (error) {
    if (!isMissingRemoteRefGitError(readGitCommandFailureText(error))) {
      throw error
    }
  }
  const tag = `refs/tags/${ref}`
  await fetchRevision(tag)
  return tag
}

/** A server refusing a partial-clone filter; Git's English wording, like Orca's other Git classifiers. */
const FILTER_REFUSAL = /filter '[^']*' not supported|did not send all necessary objects/

/** A server refusing a blob fetch by id or by size: wants by blob id are refused like unadvertised refs. */
const BLOB_FETCH_REFUSAL = new RegExp(
  `Server does not allow request for unadvertised object|upload-pack: not our ref|${FILTER_REFUSAL.source}`
)

const LIST_LOCAL_OBJECTS_ARGS = ['cat-file', '--batch-check=%(objectname)', '--batch-all-objects']

function createBlobFetcher(
  repository: string,
  commit: string,
  download: (args: readonly string[], stdin?: string) => Promise<void>
): PluginGitObjectFetcher {
  // Listed from local packs, which never lazily fetches; a server that ignored the filter sent every blob.
  const listLocal = async (): Promise<Set<string>> =>
    new Set((await runPluginGit(LIST_LOCAL_OBJECTS_ARGS, repository)).split('\n'))
  let local: Set<string> | undefined
  let fetchedUpTo = 0
  const readMissing = async (
    objects: readonly string[]
  ): Promise<{ present: Set<string>; missing: string[] }> => {
    const present = (local ??= await listLocal())
    return { present, missing: [...new Set(objects)].filter((object) => !present.has(object)) }
  }
  const presentAmong = (objects: readonly string[], present: ReadonlySet<string>): Set<string> =>
    new Set(objects.filter((object) => present.has(object)))
  return {
    fetchObjects: async (objects) => {
      const { present, missing } = await readMissing(objects)
      if (missing.length > 0) {
        await download(PLUGIN_GIT_FETCH_OBJECTS_ARGS, `${missing.join('\n')}\n`)
        for (const object of missing) {
          present.add(object)
        }
      }
      return new Set(objects).size - missing.length
    },
    fetchBlobsUpTo: async (objects, maxBytes) => {
      const { present, missing } = await readMissing(objects)
      if (missing.length === 0 || maxBytes <= fetchedUpTo) {
        return presentAmong(objects, present)
      }
      await download(pluginGitFetchBlobsUpToArgs(commit, maxBytes))
      fetchedUpTo = maxBytes
      local = await listLocal()
      return presentAmong(objects, local)
    }
  }
}

/** Writes one ref's exact files into an empty destination and returns its commit. */
export async function checkoutPluginGitSource(input: {
  url: string
  ref: string
  /** Plugin directory inside the repository; absent means the repository root. */
  path?: string
  destination: string
  maxDownloadBytes?: number
}): Promise<string> {
  await mkdir(input.destination, { recursive: true })
  if ((await readdir(input.destination)).length > 0) {
    throw new Error('plugin Git destination must be empty')
  }
  const { commit } = await readPluginGitCommit(
    {
      ...input,
      maxDownloadBytes: input.maxDownloadBytes ?? PLUGIN_GIT_DOWNLOAD_MAX_BYTES,
      // Why only a nested source over HTTP(S): the repository's other files never have to arrive,
      // while SSH keeps one download, because a second SSH connection prompts for credentials again.
      blobless: input.path !== undefined && (await pluginGitUrlResolvesToHttp(input.url))
    },
    (repository, resolved, blobFetcher) =>
      materializePluginGitTree({
        repository,
        commit: resolved,
        destination: input.destination,
        ...(input.path ? { path: input.path } : {}),
        git: gitProcessBytes,
        ...(blobFetcher ? { blobFetcher } : {})
      })
  )
  return commit
}
