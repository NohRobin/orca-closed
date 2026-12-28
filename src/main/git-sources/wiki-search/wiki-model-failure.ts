import type {
  WikiModelFailure,
  WikiModelFailureCode
} from '../../../shared/git-sources/wiki-search-model'

/** Its message is only the code, so nothing sent to or said by a model server reaches a log. */
export class WikiModelError extends Error {
  constructor(
    readonly code: WikiModelFailureCode,
    readonly detail?: string
  ) {
    super(code)
    this.name = 'WikiModelError'
  }
}

export function wikiModelFailureOf(error: unknown): WikiModelFailure {
  if (!(error instanceof WikiModelError)) {
    return { code: 'storage' }
  }
  return { code: error.code, ...(error.detail ? { detail: error.detail } : {}) }
}
