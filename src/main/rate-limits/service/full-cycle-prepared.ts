import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import type { GatedUsageProvider, InternalRateLimitState } from './service-types'
import type { NormalizedClaudeAccountSelectionTarget } from '../../claude-accounts/selection/runtime-selection'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export type FetchAllCyclePrepared = {
  claudeTarget: NormalizedClaudeAccountSelectionTarget
  claudeGeneration: number
  claudeAuthPreparation: ClaudeRuntimeAuthPreparation | undefined
  claudeProvenance: string
  previousState: InternalRateLimitState
  opencodeConfigChanged: boolean
  opencodeGeneration: number
  opencodeSkipped: boolean
  claudeFetchGated: boolean
  providerSignals: Record<GatedUsageProvider, AbortSignal>
  results: [PromiseSettledResult<ProviderRateLimits>, PromiseSettledResult<ProviderRateLimits>]
}
