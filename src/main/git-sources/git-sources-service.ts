// gitSources.* on the host. Downloads run beside each other; everything that reads or changes the
// registered state runs one at a time, so an apply always acts on the snapshot it checked.
import { createHash } from 'node:crypto'
import type {
  GitSourceApplyResult,
  GitSourceItemKind,
  GitSourceParts,
  GitSourceReview,
  GitSourceView
} from '../../shared/git-sources/git-sources'
import { stripCredentialsFromMessage } from '../../shared/git/remotes/git-remote-error'
import { parseDocsFolder, parseGitSourceAddress } from './git-source-address'
import { GitSourceError } from './git-source-error'
import { gitSourceErrorOf } from './git-source-failure'
import { downloadGitSource, partsForAddress, type FetchedGitSource } from './git-source-download'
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
import { readGitSourceSnapshot } from './git-source-snapshot'
import {
  gitSnapshotFolder,
  isSameGitAddress,
  markDefaultGitSourceAsUsers,
  readGitSources,
  removeUnusedGitSnapshots,
  writeGitSources,
  type StoredGitFetch,
  type StoredGitSource
} from './git-source-store'
import { gitWikiChanges, readGitWikiDownload, type GitWikiDownload } from './git-wiki-pages'
import { gitWikiSkillProblem, syncGitWikiSkill } from './git-wiki-skill'
import { scheduleWikiIndexing } from './wiki-search/wiki-indexer'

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

export function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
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

/** An approval counts only for the address it was given for, even where another has the same content. */
const ofAddress = ({ url, ref }: StoredGitSource, token: string): string =>
  createHash('sha256')
    .update(JSON.stringify([url, ref, token]))
    .digest('hex')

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
  const items = [
    ...(source.parts.skills
      ? await planGitSourceSkills(runtime.skills, source.id, { folder, skills }, onHost.skills)
      : []),
    ...(source.parts.mcp ? planGitSourceMcpServers(source, mcp, onHost.mcp) : [])
  ]
  return items.map((item) => ({ ...item, token: ofAddress(source, item.token) }))
}

async function viewSource(
  runtime: GitSourceRuntime,
  source: StoredGitSource,
  onHost: OnHost
): Promise<GitSourceView> {
  const { snapshot: _snapshot, from: _from, ...repository } = source.repository
  const { snapshot: wikiSnapshot, from: _wikiFrom, ...wikiState } = source.wiki
  const skillProblem = wikiSnapshot ? await gitWikiSkillProblem(onHost.skills) : null
  const downloaded = wikiSnapshot
    ? await readGitWikiDownload(gitSnapshotFolder(wikiSnapshot)).catch(() => null)
    : null
  const wiki = {
    ...wikiState,
    pageCount: downloaded?.pages.length ?? 0,
    ...(downloaded?.leftOut ? { leftOut: downloaded.leftOut } : {}),
    ...(skillProblem ? { skillProblem } : {})
  }
  const view = {
    ...source,
    ...(downloaded?.docs ? { docs: downloaded.docs } : {}),
    repository,
    wiki,
    items: []
  }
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

async function wikiDownload({ wiki: { snapshot } }: StoredGitSource): Promise<GitWikiDownload> {
  const none = { pages: [] }
  return snapshot ? readGitWikiDownload(gitSnapshotFolder(snapshot)).catch(() => none) : none
}

/** The source with a download's halves in it; a failed half keeps the copy it had. */
async function withFetched(
  current: StoredGitSource,
  { repository, wiki }: FetchedGitSource
): Promise<StoredGitSource> {
  const kept = (before: StoredGitFetch, now: StoredGitFetch | undefined): StoredGitFetch =>
    now?.error ? { ...before, error: now.error } : (now ?? before)
  const next = { ...current, repository: kept(current.repository, repository) }
  if (!wiki || wiki.error) {
    return { ...next, wiki: kept(current.wiki, wiki) }
  }
  const changes = gitWikiChanges(
    await wikiDownload(current),
    await wikiDownload({ ...current, wiki })
  )
  return { ...next, wiki: { ...wiki, changes } }
}

/** Gives agents the wiki skill while any wiki is downloaded. A failure shows on the wiki's row. */
async function syncWikiSkill(
  runtime: Pick<GitSourceRuntime, 'skills'>,
  sources: readonly StoredGitSource[]
): Promise<void> {
  const wanted = sources.some(({ parts, wiki }) => parts.wiki && wiki.snapshot)
  const onHost = await readSkillsOnHost(runtime.skills)
  await syncGitWikiSkill(runtime.skills, onHost, wanted).catch((error: unknown) => {
    console.warn('[git-sources] wiki skill:', gitSourceErrorOf(error).message)
  })
}

/** A new version of Orca may word the skill for a search it now does another way. */
export const refreshGitWikiSkill = (runtime: Pick<GitSourceRuntime, 'skills'>): Promise<void> =>
  oneAtATime(async () => {
    const sources = await readGitSources()
    if (sources.length > 0) {
      await syncWikiSkill(runtime, sources)
    }
  })

export async function addGitSource(
  runtime: GitSourceRuntime,
  input: { url: string; ref: string; parts: GitSourceParts; docs?: { folder: string } }
): Promise<GitSourceView> {
  const docs = input.docs && { folder: parseDocsFolder(input.docs.folder) }
  const address = parseGitSourceAddress(input.url, input.ref, docs)
  const parts = docs
    ? { skills: false, mcp: false, wiki: true }
    : partsForAddress(input.url, input.parts)
  const source = { ...address, parts, ...(docs ? { docs } : {}) }
  const assertNew = async (): Promise<StoredGitSource[]> => {
    const sources = await readGitSources()
    // An administrator's change of address leaves a source the id of its old one.
    const isSame = ({ id, url, ref, docs: folder }: StoredGitSource): boolean =>
      id === address.id || (!docs && !folder && url === address.url && ref === address.ref)
    if (sources.some(isSame)) {
      throw new GitSourceError('already-registered')
    }
    return sources
  }
  await oneAtATime(assertNew)
  return downloadGitSource(source, (fetched) =>
    oneAtATime(async () => {
      const halves = [fetched.repository, fetched.wiki].filter((half) => half !== undefined)
      // A repository without a wiki is still worth keeping; one that gave nothing is a wrong address.
      if (halves.every(({ error }) => error)) {
        const error = halves[0]?.error
        throw new GitSourceError(error?.code ?? 'failed', error?.detail)
      }
      const added = await withFetched({ ...source, repository: {}, wiki: {} }, fetched)
      const sources = [...(await assertNew()), added]
      await markDefaultGitSourceAsUsers(address.id)
      await writeGitSources(sources)
      await syncWikiSkill(runtime, sources)
      scheduleWikiIndexing()
      return viewStored(runtime, address.id)
    })
  )
}

export async function refreshGitSource(
  runtime: GitSourceRuntime,
  id: string
): Promise<GitSourceView> {
  const source = await oneAtATime(async () => sourceOf(await readGitSources(), id))
  return downloadGitSource(source, (fetched) =>
    oneAtATime(async () => {
      const current = sourceOf(await readGitSources(), id)
      // The administrator can move it while its old address still answers.
      if (!isSameGitAddress(current, source)) {
        return viewStored(runtime, id)
      }
      await storeSource(await withFetched(current, fetched))
      await syncWikiSkill(runtime, await readGitSources())
      scheduleWikiIndexing()
      return viewStored(runtime, id)
    })
  )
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
    await syncWikiSkill(runtime, next)
    await writeGitSources(next)
    await removeUnusedGitSnapshots(next)
    // The next pass deletes the index of a repository that's gone.
    scheduleWikiIndexing()
  })
}
