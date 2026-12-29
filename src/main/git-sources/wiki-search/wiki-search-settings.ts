import type {
  WikiModelCheck,
  WikiModelInput,
  WikiSearchStatus
} from '../../../shared/git-sources/wiki-search-model'
import { embedWikiTexts } from './wiki-embedding-client'
import { ensureWikiIndexing, scheduleWikiIndexing, wikiIndexStatus } from './wiki-indexer'
import { wikiModelFailureOf } from './wiki-model-failure'
import { forgetWikiModelOutage } from './wiki-model-outage'
import {
  clearWikiModel,
  isWikiModelSessionOnly,
  readWikiModel,
  resolveWikiModelInput,
  saveWikiModel
} from './wiki-model-store'

const CHECK_TIMEOUT_MS = 30_000

export async function wikiSearchStatus(): Promise<WikiSearchStatus> {
  ensureWikiIndexing()
  let model: WikiModelInput | null
  try {
    model = await readWikiModel()
  } catch {
    return { settings: null, unreadable: true }
  }
  if (!model) {
    return { settings: null }
  }
  const { apiKey, ...settings } = model
  const index = wikiIndexStatus()
  return {
    settings: { ...settings, hasApiKey: apiKey !== '' },
    ...(isWikiModelSessionOnly() ? { sessionOnly: true } : {}),
    ...(index ? { index } : {})
  }
}

/** Asks the typed server for one vector of a fixed word, never of wiki text. */
export async function checkWikiModel(input: WikiModelInput): Promise<WikiModelCheck> {
  try {
    const model = await resolveWikiModelInput(input)
    const [vector] = await embedWikiTexts(model, 'query', ['연결 확인'], {
      timeoutMs: CHECK_TIMEOUT_MS
    })
    forgetWikiModelOutage()
    return { ok: true, dimensions: vector!.length }
  } catch (error) {
    return { ok: false, ...wikiModelFailureOf(error) }
  }
}

/** Saves an address that may be down right now, but never one outside the company network. */
export async function saveWikiSearch(input: WikiModelInput): Promise<WikiModelCheck | null> {
  try {
    await saveWikiModel(await resolveWikiModelInput(input))
  } catch (error) {
    return { ok: false, ...wikiModelFailureOf(error) }
  }
  forgetWikiModelOutage()
  scheduleWikiIndexing()
  return null
}

/** Forgets the model and its key; the indexes made with it go too. */
export async function clearWikiSearch(): Promise<void> {
  await clearWikiModel()
  scheduleWikiIndexing()
}
