// The administrator's repositories, registered here once each. What the user then does with them wins:
// a removed one stays removed, and one the user added is never changed.
import { isFirstGitDownload } from '../../shared/git-sources/git-sources'
import {
  isSameGitAddress,
  readDefaultGitSourceRecords,
  readGitSources,
  writeDefaultGitSourceRecords,
  writeGitSources,
  type DefaultGitSourceRecords,
  type StoredGitSource
} from './git-source-store'
import { readDefaultGitSources, type DefaultGitSource } from './default-git-source-entries'
import { parseGitSourceAddress } from './git-source-address'
import { gitSourceErrorOf } from './git-source-failure'
import { oneAtATime, refreshGitSource, type GitSourceRuntime } from './git-sources-service'

const placeOf = (url: string): string => parseGitSourceAddress(url, '').id

const isRepository = (source: StoredGitSource, url: string): boolean =>
  !source.docs && placeOf(source.url) === placeOf(url)

type Registration = { sources: StoredGitSource[]; records: DefaultGitSourceRecords }

/** What registering `defaults` makes of the stored state, and which sources to download for it. */
function register(
  defaults: readonly DefaultGitSource[],
  before: Registration
): Registration & { download: string[] } {
  const sources = [...before.sources]
  const records = new Map(before.records)
  const download: string[] = []
  const isDefaults = ({ id }: StoredGitSource): boolean =>
    [...records.values()].some((record) => record.id === id && !record.byUser)

  const move = (entry: DefaultGitSource): void => {
    const { key, name, url, ref } = entry
    const record = records.get(key)!
    const index = sources.findIndex(({ id }) => id === record.id)
    const source = sources[index]
    if (!source || record.byUser || isSameGitAddress(entry, record)) {
      return
    }
    // The app was closed after the source moved and before its record did.
    if (isSameGitAddress(source, entry)) {
      records.set(key, { id: source.id, url, ref })
      return
    }
    if (!isSameGitAddress(source, record)) {
      return
    }
    if (sources.some((other) => other !== source && isRepository(other, url))) {
      return
    }
    // The id stays, since it is what the installed skills and servers are known by. The old address's
    // downloads don't: nothing of theirs may be offered or read as the new one's.
    sources[index] = { ...source, name, url, ref, repository: {}, wiki: {} }
    records.set(key, { id: source.id, url, ref })
    download.push(source.id)
  }

  for (const entry of defaults) {
    const { key, id, name, url, ref, parts } = entry
    if (records.has(key)) {
      move(entry)
      continue
    }
    const same = sources.find(
      (source) => isRepository(source, url) && (!isDefaults(source) || source.ref === ref)
    )
    if (same) {
      records.set(key, { id: same.id, url: same.url, ref: same.ref, byUser: true })
    } else if (!sources.some((source) => source.id === id)) {
      sources.push({ id, name, url, ref, parts, repository: {}, wiki: {} })
      records.set(key, { id, url, ref })
      download.push(id)
    }
  }
  return { sources, records, download }
}

/** What the last read of the administrator's file asked for; a list never waits for a slow share. */
let defaults: readonly DefaultGitSource[] = []

async function registerDefaults(restore: boolean): Promise<string[]> {
  defaults = await readDefaultGitSources().catch((error: unknown) => {
    console.warn('[git-sources] the managed settings were not opened:', error)
    return []
  })
  return oneAtATime(async () => {
    const sources = await readGitSources()
    const stored = await readDefaultGitSourceRecords().catch(
      (error: unknown): DefaultGitSourceRecords => {
        // Taken for empty at a start, it would bring back what the user removed.
        if (restore) {
          return new Map()
        }
        throw error
      }
    )
    const isHere = ([, record]: [string, { id: string }]): boolean =>
      sources.some(({ id }) => id === record.id)
    const records = restore ? new Map([...stored].filter(isHere)) : stored
    const next = register(defaults, { sources, records })
    if (next.download.length > 0) {
      await writeGitSources(next.sources)
    }
    if (JSON.stringify([...next.records]) !== JSON.stringify([...stored])) {
      await writeDefaultGitSourceRecords(next.records)
    }
    // Also the ones whose first download the last run never finished.
    const due = next.sources.filter(
      (source) =>
        next.download.includes(source.id) ||
        ([...next.records.values()].some(({ id }) => id === source.id) &&
          isFirstGitDownload(source))
    )
    return due.map(({ id }) => id)
  })
}

/** Registers what is new or has moved, then downloads that much once. Installs nothing. */
export async function registerDefaultGitSources(
  runtime: GitSourceRuntime,
  { restore = false }: { restore?: boolean } = {}
): Promise<{ downloaded: Promise<void> }> {
  const ids = await registerDefaults(restore)
  const downloads = ids.map((id) =>
    refreshGitSource(runtime, id).catch((error: unknown) => {
      console.warn('[git-sources] default repository:', gitSourceErrorOf(error).code)
    })
  )
  return { downloaded: Promise.all(downloads).then(() => undefined) }
}

/** Names of the administrator's repositories the user has removed. */
export function removedDefaultGitSources(): Promise<string[]> {
  return oneAtATime(async () => {
    if (defaults.length === 0) {
      return []
    }
    const sources = await readGitSources()
    const records = await readDefaultGitSourceRecords().catch(() => null)
    return defaults
      .filter(({ key, url }) => {
        const record = records?.get(key)
        return record
          ? !sources.some(({ id }) => id === record.id)
          : !records && !sources.some((source) => isRepository(source, url))
      })
      .map(({ name }) => name)
  })
}
