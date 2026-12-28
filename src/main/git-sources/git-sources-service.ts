// gitSources.* on the host. Downloads run beside each other; everything that reads or changes the
// registered state runs one at a time, so an apply always acts on the snapshot it checked.
import type {
  GitSourceApplyResult,
  GitSourceItemKind,
  GitSourceParts,
  GitSourceReview,
  GitSourceView
} from '../../shared/git-sources/git-sources'
import { stripCredentialsFromMessage } from '../../shared/git/remotes/git-remote-error'
import { parseGitSourceAddress } from './git-source-address'
import { GitSourceError } from './git-source-error'
import { gitSourceErrorOf } from './git-source-failure'
import { readGitSourceCommit } from './git-source-files'
import { isPendingGitItem, type PlannedGitItem } from './git-source-item'
import {
  planGitSourceSkills,
  readSkillsOnHost,
  removeGitSourceSkills,
  type GitSourceSkillRuntime,
  type SkillsOnHost
} from './git-source-skills'
import {
  planGitSourceMcpServers,
  readHostMcpEntries,
  removeGitSourceMcpServers,
  type McpServersOnHost
} from './git-source-mcp-servers'
import { readGitSourceSnapshot, writeGitSourceSnapshot } from './git-source-snapshot'
import {
  gitSnapshotFolder,
  readGitSources,
  removeUnusedGitSnapshots,
  withNewGitSnapshot,
  writeGitSources,
  type StoredGitSource
} from './git-source-store'

export type GitSourceRuntime = {
  skills: GitSourceSkillRuntime
  /** Names of the MCP servers the user set up inside the agents themselves. */
  agentMcpServerNames(): Promise<ReadonlySet<string>>
}

type OnHost = { skills: SkillsOnHost; mcp: McpServersOnHost }

async function readHost({ skills, agentMcpServerNames }: GitSourceRuntime): Promise<OnHost> {
  const [skillsOnHost, entries, agentServerNames] = await Promise.all([
    readSkillsOnHost(skills),
    readHostMcpEntries(),
    agentMcpServerNames()
  ])
  return { skills: skillsOnHost, mcp: { entries, agentServerNames } }
}

let queue: Promise<unknown> = Promise.resolve()

function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work)
  queue = run.catch(() => undefined)
  return run
}

const now = (): string => new Date().toISOString()

function sourceOf(sources: readonly StoredGitSource[], id: string): StoredGitSource {
  const source = sources.find((candidate) => candidate.id === id)
  if (!source) {
    throw new GitSourceError('not-registered')
  }
  return source
}

async function storeSource(changed: StoredGitSource): Promise<void> {
  const sources = await readGitSources()
  const next = sources.map((source) => (source.id === changed.id ? changed : source))
  await writeGitSources(next)
  await removeUnusedGitSnapshots(next)
}

async function planSource(
  runtime: GitSourceRuntime,
  source: StoredGitSource,
  onHost: OnHost
): Promise<PlannedGitItem[]> {
  const { snapshot } = source.repository
  // Without a snapshot nothing is known of the repository, so nothing may look deleted from it.
  if (!snapshot) {
    return []
  }
  const folder = gitSnapshotFolder(snapshot)
  const { skills, mcp } = await readGitSourceSnapshot(folder)
  return [
    ...(source.parts.skills
      ? await planGitSourceSkills(runtime.skills, source.id, { folder, skills }, onHost.skills)
      : []),
    ...(source.parts.mcp ? planGitSourceMcpServers(source, mcp, onHost.mcp) : [])
  ]
}

async function viewSource(
  runtime: GitSourceRuntime,
  source: StoredGitSource,
  onHost: OnHost
): Promise<GitSourceView> {
  const { snapshot: _snapshot, ...repository } = source.repository
  const view = { ...source, repository, items: [] }
  try {
    const items = await planSource(runtime, source, onHost)
    return { ...view, items: items.map(({ review: _review, apply: _apply, ...item }) => item) }
  } catch (error) {
    const { code, message } = gitSourceErrorOf(error)
    return { ...view, repository: { ...repository, error: { code, detail: message, at: now() } } }
  }
}

async function viewStored(runtime: GitSourceRuntime, id: string): Promise<GitSourceView> {
  const source = sourceOf(await readGitSources(), id)
  return viewSource(runtime, source, await readHost(runtime))
}

export function listGitSources(runtime: GitSourceRuntime): Promise<GitSourceView[]> {
  return oneAtATime(async () => {
    const sources = await readGitSources()
    if (sources.length === 0) {
      return []
    }
    const onHost = await readHost(runtime)
    return Promise.all(sources.map((source) => viewSource(runtime, source, onHost)))
  })
}

/** Downloads the repository, then hands `store` its fetch state; a failed download reaches it too. */
async function fetchRepository(
  source: Pick<StoredGitSource, 'url' | 'ref' | 'parts' | 'repository'>,
  store: (repository: StoredGitSource['repository']) => Promise<void>
): Promise<void> {
  let commit = ''
  try {
    await withNewGitSnapshot(
      async (folder) => {
        commit = (
          await readGitSourceCommit(source, (files) =>
            writeGitSourceSnapshot(files, folder, source.parts)
          )
        ).commit
      },
      (snapshot) => store({ snapshot, commit, refreshedAt: now() })
    )
  } catch (error) {
    if (commit) {
      throw error
    }
    const { code, message } = gitSourceErrorOf(error)
    await store({ ...source.repository, error: { code, detail: message, at: now() } })
  }
}

export async function addGitSource(
  runtime: GitSourceRuntime,
  input: { url: string; ref: string; parts: GitSourceParts }
): Promise<GitSourceView> {
  const address = parseGitSourceAddress(input.url, input.ref)
  const assertNew = async (): Promise<StoredGitSource[]> => {
    const sources = await readGitSources()
    if (sources.some(({ id }) => id === address.id)) {
      throw new GitSourceError('already-registered')
    }
    return sources
  }
  await oneAtATime(assertNew)
  await fetchRepository({ ...address, parts: input.parts, repository: {} }, async (repository) => {
    if (repository.error) {
      throw new GitSourceError(repository.error.code, repository.error.detail)
    }
    await oneAtATime(async () =>
      writeGitSources([...(await assertNew()), { ...address, parts: input.parts, repository }])
    )
  })
  return oneAtATime(() => viewStored(runtime, address.id))
}

export async function refreshGitSource(
  runtime: GitSourceRuntime,
  id: string
): Promise<GitSourceView> {
  const source = await oneAtATime(async () => sourceOf(await readGitSources(), id))
  await fetchRepository(source, (repository) =>
    oneAtATime(async () => {
      const current = sourceOf(await readGitSources(), id)
      // A failure keeps whichever snapshot is current by now, not the one this refresh began with.
      const kept = repository.error
        ? { ...current.repository, error: repository.error }
        : repository
      await storeSource({ ...current, repository: kept })
    })
  )
  return oneAtATime(() => viewStored(runtime, id))
}

export function reviewGitSourceItem(
  runtime: GitSourceRuntime,
  target: { id: string; kind: GitSourceItemKind; name: string }
): Promise<GitSourceReview> {
  return oneAtATime(async () => {
    const source = sourceOf(await readGitSources(), target.id)
    const items = await planSource(runtime, source, await readHost(runtime))
    const item = items.find(({ kind, name }) => kind === target.kind && name === target.name)
    if (!item) {
      throw new GitSourceError('failed', 'unknown item')
    }
    return { token: item.token, files: await item.review() }
  })
}

type ApprovedItem = { kind: GitSourceItemKind; name: string; token: string }

async function applyApproved(
  planned: readonly PlannedGitItem[],
  approved: ApprovedItem
): Promise<GitSourceApplyResult> {
  const { kind, name, token } = approved
  const item = planned.find((candidate) => candidate.kind === kind && candidate.name === name)
  // The token names the content the user saw, so anything newer needs a new approval.
  if (!item || item.token !== token || !isPendingGitItem(item)) {
    return { kind, name, outcome: 'skipped', reason: 'stale' }
  }
  try {
    return { kind, name, ...(await item.apply()) }
  } catch (error) {
    const detail = stripCredentialsFromMessage(
      error instanceof Error ? error.message : String(error)
    ).slice(0, 300)
    return { kind, name, outcome: 'failed', detail }
  }
}

export function applyGitSourceItems(
  runtime: GitSourceRuntime,
  id: string,
  approved: readonly ApprovedItem[]
): Promise<GitSourceView> {
  return oneAtATime(async () => {
    const source = sourceOf(await readGitSources(), id)
    const planned = await planSource(runtime, source, await readHost(runtime))
    const results: GitSourceApplyResult[] = []
    for (const item of approved) {
      results.push(await applyApproved(planned, item))
    }
    await storeSource({ ...source, lastApply: { at: now(), results } })
    return viewStored(runtime, id)
  })
}

export function removeGitSource(runtime: GitSourceRuntime, id: string): Promise<void> {
  return oneAtATime(async () => {
    sourceOf(await readGitSources(), id)
    // Uninstall first: while the source stays registered, a failure here can be tried again.
    await removeGitSourceSkills(runtime.skills, id)
    await removeGitSourceMcpServers(id)
    const next = (await readGitSources()).filter((source) => source.id !== id)
    await writeGitSources(next)
    await removeUnusedGitSnapshots(next)
  })
}
