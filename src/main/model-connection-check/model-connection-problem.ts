import type { ModelConnectionProblem } from '../../shared/model-connection/model-connection-check'

export class ModelConnectionError extends Error {
  constructor(readonly problem: ModelConnectionProblem) {
    super(`Model connection check failed: ${problem}`)
    this.name = 'ModelConnectionError'
  }
}

const NETWORK =
  /ECONNREFUSED|ECONNRESET|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EAI_AGAIN|connection (?:refused|error|reset|closed)|unable to connect|cannot connect|failed to connect|fetch failed|socket|certificate|provider\.transport/i
const AUTH =
  /authenticat|unauthori[sz]ed|invalid (?:proxy server token|api key|x-api-key)|provider\.auth|ProviderAuthError|not logged in/i
const MODEL =
  /invalid model name|selected model|model[^.\n]{0,120}(?:does not exist|not found|not exist|unavailable|not available|not supported)|(?:not found|unknown|no such|not allowed to access)[^.\n]{0,40}model|ModelNotFound|key_model_access_denied/i
const TOOL =
  /tool[ _-]?(?:choice|call|use|parser)|tools?\b[^.\n]{0,40}(?:not support|unsupported|invalid)/i

function statusOf(detail: unknown, text: string): number | null {
  if (typeof detail === 'object' && detail !== null) {
    for (const [key, value] of Object.entries(detail)) {
      if (/^(?:status|statusCode|api_error_status)$/.test(key) && typeof value === 'number') {
        return value
      }
      const nested = typeof value === 'object' ? statusOf(value, '') : null
      if (nested !== null) {
        return nested
      }
    }
  }
  const named = /API Error: (\d{3})\b/.exec(text)?.[1]
  return named ? Number(named) : null
}

/** Names what a CLI's own error means. The text decides nothing it does not clearly say. */
export function modelConnectionProblemFrom(detail: unknown): ModelConnectionProblem {
  const text = typeof detail === 'string' ? detail : (JSON.stringify(detail) ?? '')
  const status = statusOf(detail, text)
  // A key without access to the model also answers 401 or 403.
  if (MODEL.test(text)) {
    return 'modelName'
  }
  if (status === 401 || status === 403) {
    return 'authFailed'
  }
  if (status === 404) {
    return 'modelName'
  }
  if (status !== null && status >= 400 && status < 500 && TOOL.test(text)) {
    return 'toolFormat'
  }
  if (status !== null) {
    return status >= 500 || status === 429 ? 'serverError' : 'unknown'
  }
  if (AUTH.test(text)) {
    return 'authFailed'
  }
  return NETWORK.test(text) ? 'connectionFailed' : 'unknown'
}
