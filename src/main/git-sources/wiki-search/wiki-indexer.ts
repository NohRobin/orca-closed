// Keeps every downloaded wiki's vectors up to date in the background, one request at a time. Each
// pass embeds only what the files don't hold, so stopping at any point loses at most one request.
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  WIKI_MODEL_PRESETS,
  wikiEmbeddingsUrl,
  type WikiIndexStatus,
  type WikiModelInput
} from '../../../shared/git-sources/wiki-search-model'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import { gitSnapshotFolder, gitSourcesFolder, readGitSources } from '../git-source-store'
import { readGitWikiSnapshot, type GitWikiPage } from '../git-wiki-pages'
import { embedSections, sectionBatches } from './wiki-document-embedding'
import { indexedSections, type IndexedSection } from './wiki-index-sections'
import { WikiModelError, wikiModelFailureOf } from './wiki-model-failure'
import { forgetWikiModelOutage } from './wiki-model-outage'
import { readWikiModel } from './wiki-model-store'
import { WikiVectorFile } from './wiki-vector-file'

const RETRY_MINUTES = [1, 2, 5, 10, 30]
const INDEX_FILE = /^([a-f0-9]{16})\.vec(?:\.tmp)?$/

type OpenIndex = { modelKey: string; file: WikiVectorFile }
type WikiToIndex = { file: WikiVectorFile; sections: IndexedSection[]; missing: IndexedSection[] }

const open = new Map<string, OpenIndex>()
let status: WikiIndexStatus | undefined
let request = 0
let running = false
let stop = new AbortController()
let retry: ReturnType<typeof setTimeout> | undefined
let failures = 0
let rebuild = false

const indexFolder = (): string => join(gitSourcesFolder(), 'wiki-index')
const indexFile = (id: string): string => join(indexFolder(), `${id}.vec`)

export const wikiIndexStatus = (): WikiIndexStatus | undefined => status

/** Anything that makes other vectors: a change of it starts the index over. */
export const wikiModelKey = (model: WikiModelInput): string =>
  JSON.stringify([
    // Two servers can give different models the same name.
    wikiEmbeddingsUrl(model.baseUrl)?.href ?? model.baseUrl,
    model.model,
    model.queryPrefix,
    model.documentPrefix,
    WIKI_MODEL_PRESETS[model.preset].dimensions ?? null
  ])

async function openIndex(id: string, modelKey: string): Promise<WikiVectorFile> {
  const known = open.get(id)
  if (known?.modelKey === modelKey) {
    return known.file
  }
  const file = await WikiVectorFile.open(indexFile(id), modelKey)
  open.set(id, { modelKey, file })
  return file
}

/** The section vectors of one wiki, or null until all of it is indexed with this model. */
export function readyWikiIndex(
  id: string,
  model: WikiModelInput,
  sections: readonly IndexedSection[]
): WikiVectorFile | null {
  const known = open.get(id)
  return known?.modelKey === wikiModelKey(model) &&
    sections.every(({ hash }) => known.file.get(hash))
    ? known.file
    : null
}

type DownloadedWiki = { id: string; pages: GitWikiPage[] }

async function readWikis(): Promise<DownloadedWiki[]> {
  const sources = (await readGitSources()).filter(({ parts, wiki }) => parts.wiki && wiki.snapshot)
  return Promise.all(
    sources.map(async ({ id, wiki }) => ({
      id,
      pages: await readGitWikiSnapshot(gitSnapshotFolder(wiki.snapshot!))
    }))
  )
}

async function removeIndexesExcept(ids: ReadonlySet<string>): Promise<void> {
  for (const id of open.keys()) {
    if (!ids.has(id)) {
      open.delete(id)
    }
  }
  for (const name of await readdir(indexFolder()).catch(() => [])) {
    const id = INDEX_FILE.exec(name)?.[1]
    if (id && !ids.has(id)) {
      await removeTree(join(indexFolder(), name)).catch(() => undefined)
    }
  }
}

async function wikiToIndex(wiki: DownloadedWiki, modelKey: string): Promise<WikiToIndex> {
  const file = await openIndex(wiki.id, modelKey)
  const sections = await indexedSections(wiki.pages)
  const missing = new Map(
    sections.filter(({ hash }) => !file.get(hash)).map((section) => [section.hash, section])
  )
  return { file, sections, missing: [...missing.values()] }
}

/** True when it finished; false when vectors of another size made it start the index over. */
async function indexWikis(signal: AbortSignal): Promise<boolean> {
  // A refresh can replace a snapshot between naming and reading it; the next read finds the new one.
  const downloaded = await readWikis().catch(readWikis)
  await removeIndexesExcept(new Set(downloaded.map(({ id }) => id)))
  const model = downloaded.length > 0 ? await readWikiModel() : null
  if (rebuild || !model) {
    await removeIndexesExcept(new Set())
    rebuild = false
  }
  if (!model) {
    status = undefined
    return true
  }
  const wikis: WikiToIndex[] = []
  for (const wiki of downloaded) {
    wikis.push(await wikiToIndex(wiki, wikiModelKey(model)))
  }
  const count = (list: (wiki: WikiToIndex) => readonly IndexedSection[]): number =>
    wikis.reduce((sum, wiki) => sum + new Set(list(wiki).map(({ hash }) => hash)).size, 0)
  const total = count(({ sections }) => sections)
  let done = total - count(({ missing }) => missing)
  for (const { file, sections, missing } of wikis) {
    for (const batch of sectionBatches(missing)) {
      status = { state: 'indexing', done, total }
      const vectors = await embedSections(model, batch, signal)
      signal.throwIfAborted()
      const entries = batch.map(({ hash }, at) => ({ hash, vector: vectors[at]! }))
      if (!(await file.append(entries))) {
        rebuild = true
        return false
      }
      done += batch.length
    }
    await file.keepOnly(new Set(sections.map(({ hash }) => hash)))
  }
  status = { state: 'ready', done, total }
  forgetWikiModelOutage()
  return true
}

function waitToRetry(error: unknown): void {
  const failure = wikiModelFailureOf(error)
  const minutes = RETRY_MINUTES[Math.min(failures, RETRY_MINUTES.length - 1)]!
  failures += 1
  console.warn(`[git-sources] wiki indexing stopped: ${failure.code} ${failure.detail ?? ''}`)
  const delay = minutes * 60_000
  status = {
    state: 'waiting',
    done: status?.done ?? 0,
    total: status?.total ?? 0,
    failure,
    retryAt: new Date(Date.now() + delay).toISOString()
  }
  retry = setTimeout(startIndexing, delay)
  retry.unref?.()
}

async function runRequested(): Promise<void> {
  for (let answered = -1; answered !== request;) {
    answered = request
    stop = new AbortController()
    try {
      // A server that keeps changing its vector size has no index worth starting a third time.
      if (!(await indexWikis(stop.signal)) && !(await indexWikis(stop.signal))) {
        throw new WikiModelError('bad-response')
      }
      failures = 0
    } catch (error) {
      if (answered === request) {
        waitToRetry(error)
      }
    }
  }
  running = false
}

function startIndexing(): void {
  request += 1
  clearTimeout(retry)
  stop.abort()
  // What's left isn't known until the pages are read; a finished count would pass for done.
  status =
    status?.state === 'indexing' || status?.state === 'waiting'
      ? { state: 'indexing', done: status.done, total: status.total }
      : { state: 'indexing', done: 0, total: 0 }
  if (running) {
    return
  }
  running = true
  void runRequested()
}

/** Brings the index up to date with the registered wikis and the saved model, in the background. */
export function scheduleWikiIndexing(): void {
  failures = 0
  startIndexing()
}

/** Starts indexing once if nothing has yet, such as after a restart. */
export function ensureWikiIndexing(): void {
  if (request === 0) {
    scheduleWikiIndexing()
  }
}

/** For when the server now answers with vectors the index can't be compared to. */
export function rebuildWikiIndexes(): void {
  rebuild = true
  scheduleWikiIndexing()
}

/** After another process or a failed read left the index behind what is registered now. */
export function catchUpWikiIndex(): void {
  if (request === 0 || status?.state === 'ready') {
    scheduleWikiIndexing()
  }
}
