import type { OpenCodeGoUsageWindows } from './opencode-go-status-parsing'
import type { UsageRateLimitFailureKind } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

export const OPENCODE_GO_USAGE_API_URL = ''

export type OpenCodeGoUsageApiOutcome =
  | { kind: 'ok'; windows: OpenCodeGoUsageWindows }
  | { kind: 'unauthorized' }
  | { kind: 'no-subscription' }
  | { kind: 'failed'; message: string; failureKind?: UsageRateLimitFailureKind }

export async function fetchOpenCodeGoUsageWithApiKey(
  _apiKey: string,
  _signal?: AbortSignal,
  _orgId?: string
): Promise<OpenCodeGoUsageApiOutcome> {
  return {
    kind: 'failed',
    message: 'External OpenCode Go usage polling is disabled in this build.'
  }
}
