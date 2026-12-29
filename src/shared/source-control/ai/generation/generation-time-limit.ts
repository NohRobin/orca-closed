import type { SourceControlAiSettings } from '../settings/source-control-ai-settings-types'

export const DEFAULT_GENERATION_TIME_LIMIT_SECONDS = 60
const MAX_GENERATION_TIME_LIMIT_SECONDS = 600

/** The waits Settings offers, in seconds. */
export const GENERATION_TIME_LIMIT_CHOICES = [
  DEFAULT_GENERATION_TIME_LIMIT_SECONDS,
  120,
  180,
  300,
  MAX_GENERATION_TIME_LIMIT_SECONDS
] as const

/** Clamped, since settings files are hand-edited and a paired client names its own limit. */
export function generationTimeLimitSeconds(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(
        Math.max(Math.round(value), DEFAULT_GENERATION_TIME_LIMIT_SECONDS),
        MAX_GENERATION_TIME_LIMIT_SECONDS
      )
    : DEFAULT_GENERATION_TIME_LIMIT_SECONDS
}

/** The limit as a generation param; absent for the default, so older hosts see an unchanged request. */
export function generationTimeLimitParam(
  settings: Pick<SourceControlAiSettings, 'generationTimeLimitSeconds'> | null | undefined
): { timeLimitSeconds?: number } {
  const seconds = generationTimeLimitSeconds(settings?.generationTimeLimitSeconds)
  return seconds === DEFAULT_GENERATION_TIME_LIMIT_SECONDS ? {} : { timeLimitSeconds: seconds }
}
