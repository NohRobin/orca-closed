// Remembers that the model server doesn't answer, so only one question waits for it: later ones
// search by keywords at once while the server is asked again behind them.
import type {
  WikiModelFailure,
  WikiModelInput
} from '../../../shared/git-sources/wiki-search-model'
import { embedWikiTexts } from './wiki-embedding-client'
import { wikiModelFailureOf } from './wiki-model-failure'

const ASK_AGAIN_MS = 10_000
const OUTAGES = new Set(['timeout', 'network', 'server', 'busy'])

let outage: { model: string; failure: WikiModelFailure; askedAt: number } | null = null

const settingsOf = (model: WikiModelInput): string => JSON.stringify(model)

export function forgetWikiModelOutage(): void {
  outage = null
}

export function noteWikiModelFailure(model: WikiModelInput, failure: WikiModelFailure): void {
  if (OUTAGES.has(failure.code)) {
    outage = { model: settingsOf(model), failure, askedAt: Date.now() }
  }
}

/** Why the server is taken to be down still; finds out about its return without being waited for. */
export function currentWikiModelOutage(
  model: WikiModelInput,
  timeoutMs: number
): WikiModelFailure | null {
  if (outage?.model !== settingsOf(model)) {
    return null
  }
  const known = outage
  if (Date.now() - known.askedAt >= ASK_AGAIN_MS) {
    known.askedAt = Date.now()
    // A fixed word: nobody's question goes out twice.
    void embedWikiTexts(model, 'query', ['연결 확인'], { timeoutMs }).then(
      () => {
        if (outage === known) {
          outage = null
        }
      },
      (error) => {
        known.failure = wikiModelFailureOf(error)
        known.askedAt = Date.now()
      }
    )
  }
  return known.failure
}
