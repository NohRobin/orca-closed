import { parseAgentHookJson } from './request-body'

export function parseHookBodyPayloadRecord(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null) {
    return null
  }
  const rawPayload = (body as Record<string, unknown>).payload
  const payload =
    typeof rawPayload === 'string'
      ? (() => {
          try {
            return parseAgentHookJson(rawPayload)
          } catch {
            return null
          }
        })()
      : rawPayload
  return typeof payload === 'object' && payload !== null
    ? (payload as Record<string, unknown>)
    : null
}
