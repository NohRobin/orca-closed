// `<userData>/git-sources`: sources.json names each repository's current snapshot folder. A refresh
// writes a new folder and then switches the name, so a failed or interrupted one loses nothing.
import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import * as z from 'zod'
import type {
  GitSourceApplyResult,
  GitSourceErrorCode,
  GitSourceParts
} from '../../shared/git-sources/git-sources'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import { GitSourceError } from './git-source-error'

const SNAPSHOT_NAME = /^r-[a-f0-9]{16}$/

const FetchState = lazyZodSchema(() =>
  z.object({
    snapshot: z.string().regex(SNAPSHOT_NAME).optional(),
    commit: z.string().optional(),
    refreshedAt: z.string().optional(),
    error: z
      .object({
        code: z.string().transform((code) => code as GitSourceErrorCode),
        detail: z.string(),
        at: z.string()
      })
      .optional()
  })
)

const StoredSource = lazyZodSchema(() =>
  z.object({
    id: z.string().regex(/^[a-f0-9]{16}$/),
    name: z.string(),
    url: z.string(),
    ref: z.string(),
    parts: z.object({ skills: z.boolean(), mcp: z.boolean() }) satisfies z.ZodType<GitSourceParts>,
    repository: FetchState,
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

export async function readGitSources(): Promise<StoredGitSource[]> {
  let text: string
  try {
    text = await readFile(stateFile(), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw new GitSourceError('state-unreadable')
  }
  try {
    return StoredSources.parse(JSON.parse(text)).sources
  } catch {
    throw new GitSourceError('state-unreadable')
  }
}

export async function writeGitSources(sources: readonly StoredGitSource[]): Promise<void> {
  await writeSkillStateFile(stateFile(), { version: 1, sources })
}

/** Snapshots a refresh is still writing, which no source names yet. */
const beingWritten = new Set<string>()

/** Writes a snapshot, then keeps it from cleanup until `store` has kept or dropped its name. */
export async function withNewGitSnapshot<T>(
  write: (folder: string) => Promise<void>,
  store: (snapshot: string) => Promise<T>
): Promise<T> {
  const snapshot = `r-${randomBytes(8).toString('hex')}`
  beingWritten.add(snapshot)
  try {
    await mkdir(gitSnapshotFolder(snapshot), { recursive: true, mode: 0o700 })
    await write(gitSnapshotFolder(snapshot))
    return await store(snapshot)
  } finally {
    beingWritten.delete(snapshot)
  }
}

/** Best effort: Windows can hold an old snapshot open, and the next change tries it again. */
export async function removeUnusedGitSnapshots(sources: readonly StoredGitSource[]): Promise<void> {
  const used = new Set(sources.map((source) => source.repository.snapshot))
  for (const name of await readdir(snapshotsFolder()).catch(() => [])) {
    if (SNAPSHOT_NAME.test(name) && !used.has(name) && !beingWritten.has(name)) {
      await rm(gitSnapshotFolder(name), { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
