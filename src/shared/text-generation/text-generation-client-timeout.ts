import { generationTimeLimitSeconds } from '../source-control/ai/generation/generation-time-limit'

/** Clients wait past the host's generation limit so its own timeout error arrives instead of a transport one. */
export function textGenerationClientTimeoutMs(timeLimitSeconds?: number): number {
  return (generationTimeLimitSeconds(timeLimitSeconds) + 15) * 1_000
}

export const TEXT_GENERATION_CLIENT_TIMEOUT_MS = textGenerationClientTimeoutMs()
