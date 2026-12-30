// `<userData>/git-sources`: sources.json names each repository's current snapshot folder. A refresh
// writes a new folder and then switches the name, so a failed or interrupted one loses nothing.
import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import * as z from 'zod'
import {
  GIT_SOURCE_ERROR_CODES,
  type GitSourceApplyResult,
  type GitSourceParts
} from '../../shared/git-sources/git-sources'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import { isENOENT } from '../filesystem/local-file-io/filesystem-path-containment'
import { GitSourceError } from './git-source-error'

const SNAPSHOT_NAME = /^r-[a-f0-9]{16}$/

const FetchState = lazyZodSchema(() =>
  z.object({
    snapshot: z.string().regex(SNAPSHOT_NAME).optional(),
    commit: z.string().optional(),
    refreshedAt: z.string().optional(),
    /** The address it came from. An older Orca drops this, but never changes a source's address. */
    from: z.object({ url: z.string(), ref: z.string() }).optional(),
    error: z
      .object({
        code: z.enum(GIT_SOURCE_ERROR_CODES).catch('failed'),
        detail: z.string(),
        at: z.string()
      })
      .optional()
  })
)

const ChangedPages = lazyZodSchema(() =>
  z.object({ count: z.number(), names: z.array(z.string()) })
)

const WikiState = lazyZodSchema(() =>
  FetchState.extend({
    changes: z
      .object({ added: ChangedPages, changed: ChangedPages, removed: ChangedPages })
      .optional()
  })
)

const StoredSource = lazyZodSchema(() =>
  z.object({
    id: z.string().regex(/^[a-f0-9]{16}$/),
    name: z.string(),
    url: z.string(),
    ref: z.string(),
    parts: z.object({
      skills: z.boolean(),
      mcp: z.boolean(),
      wiki: z.boolean()
    }) satisfies z.ZodType<GitSourceParts>,
    docs: z.object({ folder: z.string() }).optional(),
    repository: FetchState,
    wiki: WikiState,
    lastApply: z
      .object({
        at: z.string(),
        results: z.array(z.custom<GitSourceApplyResult>((value) => typeof value === 'object'))
      })
      .optional()
  })
)

const StoredSources = lazyZodSchema(() =>
  z.object({ version: z.literal(1), sources: z.array(StoredSource) })
)

export type StoredGitSource = z.infer<typeof StoredSource>
export type StoredGitFetch = z.infer<typeof FetchState>

export const gitSourcesFolder = (): string => join(getProfileUserDataPath(), 'git-sources')
const stateFile = (): string => join(gitSourcesFolder(), 'sources.json')
const snapshotsFolder = (): string => join(gitSourcesFolder(), 'snapshots')
export const gitSnapshotFolder = (snapshot: string): string => join(snapshotsFolder(), snapshot)

export const isSameGitAddress = (
  one: Pick<StoredGitSource, 'url' | 'ref'>,
  other: Pick<StoredGitSource, 'url' | 'ref'>
): boolean => one.url === other.url && one.ref === other.ref

/** What another address gave is never this source's to show, offer or search. */
function withOwnDownloads(source: StoredGitSource): StoredGitSource {
  const isOwn = ({ from }: StoredGitFetch): boolean => !from || isSameGitAddress(from, source)
  return {
    ...source,
    repository: isOwn(source.repository) ? source.repository : {},
    wiki: isOwn(source.wiki) ? source.wiki : {}
  }
}

export async function readGitSources(): Promise<StoredGitSource[]> {
  let text: string
  try {
    text = await readFile(stateFile(), 'utf8')
  } catch (error) {
    if (isENOENT(error)) {
      return []
    }
    throw new GitSourceError('state-unreadable')
  }
  try {
    return StoredSources.parse(JSON.parse(text)).sources.map(withOwnDownloads)
  } catch {
    throw new GitSourceError('state-unreadable')
  }
}

export async function writeGitSources(sources: readonly StoredGitSource[]): Promise<void> {
  await writeSkillStateFile(stateFile(), { version: 1, sources })
}

const DefaultRecords = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    defaults: z.record(
      z.string(),
      z.object({
        id: z.string(),
        url: z.string(),
        ref: z.string(),
        /** The user added this repository, so the administrator's changes pass it by. */
        byUser: z.literal(true).optional()
      })
    )
  })
)

/** By the administrator's key: the source each became here and the address it was given. One whose
 *  source is gone was removed by the user. */
export type DefaultGitSourceRecords = Map<
  string,
  { id: string; url: string; ref: string; byUser?: true }
>

// Beside sources.json, which an older Orca rewrites without what it doesn't know.
const defaultRecordsFile = (): string => join(gitSourcesFolder(), 'defaults.json')

export async function readDefaultGitSourceRecords(): Promise<DefaultGitSourceRecords> {
  let text: string
  try {
    text = await readFile(defaultRecordsFile(), 'utf8')
  } catch (error) {
    if (isENOENT(error)) {
      return new Map()
    }
    throw new GitSourceError('state-unreadable')
  }
  try {
    return new Map(Object.entries(DefaultRecords.parse(JSON.parse(text)).defaults))
  } catch {
    throw new GitSourceError('state-unreadable')
  }
}

export async function writeDefaultGitSourceRecords(
  records: DefaultGitSourceRecords
): Promise<void> {
  const defaults = Object.fromEntries(records)
  await writeSkillStateFile(defaultRecordsFile(), { version: 1, defaults })
}

/** The user adds this repository themselves, also where they had removed the administrator's. */
export async function markDefaultGitSourceAsUsers(id: string): Promise<void> {
  const records = await readDefaultGitSourceRecords().catch(() => null)
  const found = [...(records ?? [])].find(([, record]) => record.id === id && !record.byUser)
  if (records && found) {
    await writeDefaultGitSourceRecords(records.set(found[0], { ...found[1], byUser: true }))
  }
}

/** Snapshots a refresh is still writing, which no source names yet. */
const beingWritten = new Set<string>()

/** Writes a snapshot, kept from cleanup until it is released: once stored, or no longer wanted. */
export async function createGitSnapshot(write: (folder: string) => Promise<void>): Promise<string> {
  const snapshot = `r-${randomBytes(8).toString('hex')}`
  beingWritten.add(snapshot)
  try {
    await mkdir(gitSnapshotFolder(snapshot), { recursive: true, mode: 0o700 })
    await write(gitSnapshotFolder(snapshot))
    return snapshot
  } catch (error) {
    beingWritten.delete(snapshot)
    throw error
  }
}

export const releaseGitSnapshot = (snapshot: string): boolean => beingWritten.delete(snapshot)

/** Best effort: Windows can hold an old snapshot open, and the next change tries it again. */
export async function removeUnusedGitSnapshots(sources: readonly StoredGitSource[]): Promise<void> {
  const used = new Set(
    sources.flatMap(({ repository, wiki }) => [repository.snapshot, wiki.snapshot])
  )
  for (const name of await readdir(snapshotsFolder()).catch(() => [])) {
    if (SNAPSHOT_NAME.test(name) && !used.has(name) && !beingWritten.has(name)) {
      await rm(gitSnapshotFolder(name), { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
