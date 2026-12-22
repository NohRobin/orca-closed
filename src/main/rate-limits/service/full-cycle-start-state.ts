import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import type { ActiveRateLimitProvider, InternalRateLimitState } from './service-types'

// No Go credential: OpenCode may still bill other API keys, so its spend can stand in for Go windows.
// Written each skipped poll, so the spend slot is rewritten and refreshed every cycle; a set
// updatedAt lets a hidden-then-shown slot be suspended and restored like any reading.
function openCodeWithoutGo(): ProviderRateLimits {
  return {
    ...providerDisabledUsageSnapshot('opencode-go'),
    updatedAt: Date.now(),
    usageMetadata: { apiKeyBilling: true }
  }
}

export function buildFullCycleStartState(options: {
  previousState: InternalRateLimitState
  claude: ProviderRateLimits | null
  opencodeSkipped: boolean
  opencodeMissingCredential: boolean
  opencodeConfigChanged: boolean
  withFetchingStatus: (
    limits: ProviderRateLimits | null,
    provider: ActiveRateLimitProvider
  ) => ProviderRateLimits
}): InternalRateLimitState {
  const { previousState, withFetchingStatus } = options
  const previousOpencode = options.opencodeMissingCredential
    ? openCodeWithoutGo()
    : previousState.opencodeGo
  return {
    ...previousState,
    claude: options.claude,
    opencodeGo: options.opencodeSkipped
      ? previousOpencode
      : withFetchingStatus(options.opencodeConfigChanged ? null : previousOpencode, 'opencode-go')
  }
}
