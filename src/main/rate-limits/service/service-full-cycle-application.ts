import { RateLimitServiceFullCyclePreparation } from './service-full-cycle-preparation'
import { settleSiblingProviderResult } from './service-sibling-provider-result'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GatedUsageProvider } from './service-types'

export abstract class RateLimitServiceFullCycleApplication extends RateLimitServiceFullCyclePreparation {
  protected async runFetchAllCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<void> {
    const prepared = await this.prepareFetchAllCycle(signal, options)
    if (!prepared || signal.aborted) {
      return
    }
    const {
      claudeTarget,
      claudeGeneration,
      claudeProvenance,
      previousState,
      providerSignals,
      results: [claudeResult, opencodeGoResult]
    } = prepared

    const claude = settleSiblingProviderResult('claude', claudeResult)
    const opencodeGoSettled = settleSiblingProviderResult('opencode-go', opencodeGoResult)
    const opencodeGo: ProviderRateLimits =
      opencodeGoResult.status === 'fulfilled'
        ? opencodeGoSettled
        : { ...opencodeGoSettled, monthly: null }

    const isCurrent = (provider: GatedUsageProvider): boolean =>
      !providerSignals[provider].aborted && this.isProviderUsageEnabled(provider)
    const latestClaudeAuthPreparation =
      !prepared.claudeFetchGated &&
      isCurrent('claude') &&
      claudeGeneration === this.claudeFetchGeneration
        ? await this.claudeAuthPreparationResolver?.(claudeTarget)
        : undefined
    if (signal.aborted) {
      return
    }
    const latestClaudeProvenance = latestClaudeAuthPreparation?.provenance ?? 'system'
    // Gated Claude made no attempt; passthrough must not advance failure or stale-policy clocks.
    const shouldApplyClaude =
      !prepared.claudeFetchGated &&
      isCurrent('claude') &&
      claudeGeneration === this.claudeFetchGeneration &&
      claudeProvenance === latestClaudeProvenance &&
      this.isSameClaudeTarget(claudeTarget, this.claudeFetchTarget)
    const shouldApplyOpencode =
      !prepared.opencodeSkipped &&
      isCurrent('opencode-go') &&
      prepared.opencodeGeneration === this.opencodeFetchGeneration

    if (shouldApplyClaude) {
      this.trackWatchedProviderSettlement('claude', claude)
      this.rememberUsageReadingAccount(
        'claude',
        claudeTarget,
        prepared.claudeAuthPreparation?.configDir,
        claudeProvenance
      )
    }
    if (shouldApplyOpencode) {
      this.trackActiveFailureStreak('opencode-go', opencodeGo)
    }

    this.updateState({
      ...this.state,
      claude: shouldApplyClaude
        ? this.resolveClaudeFetchApply(claude, previousState.claude)
        : this.state.claude,
      opencodeGo: shouldApplyOpencode
        ? prepared.opencodeConfigChanged
          ? opencodeGo
          : this.applyStalePolicy(opencodeGo, previousState.opencodeGo)
        : this.state.opencodeGo
    })
  }
}
