import { RateLimitServiceFullCycleApplication } from './service-full-cycle-application'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export abstract class RateLimitServiceProviderCycles extends RateLimitServiceFullCycleApplication {
  protected async runFetchClaudeOnlyCycle(
    signal: AbortSignal,
    options?: { force?: boolean; allowDisabled?: boolean }
  ): Promise<void> {
    if (signal.aborted) {
      return
    }
    const allowDisabled = options?.allowDisabled === true
    if (!allowDisabled && !this.isProviderUsageEnabled('claude')) {
      this.updateState({ ...this.state, claude: providerDisabledUsageSnapshot('claude') })
      return
    }
    const claudeProviderSignal = this.providerUsageAbortSignal('claude')
    const claudeSignal = allowDisabled
      ? AbortSignal.any([signal, this.claudeUsageAbortController.signal])
      : AbortSignal.any([signal, this.claudeUsageAbortController.signal, claudeProviderSignal])
    // Why: automated checks must honor the endpoint's Retry-After even when live display is available.
    if (!options?.force && this.shouldSkipAutomatedFetch('claude', this.state.claude)) {
      return
    }
    const oauthEnabled = this.isClaudeOAuthUsageEnabled()
    const claudeTarget = this.claudeFetchTarget
    // Why: capture before the resolver await so an account switch during it invalidates both the snapshot and the state apply.
    const claudeGeneration = this.claudeFetchGeneration
    const claudeAuthPreparation = await this.claudeAuthPreparationResolver?.(claudeTarget)
    if (
      signal.aborted ||
      (!allowDisabled &&
        (claudeProviderSignal.aborted || !this.isProviderUsageEnabled('claude'))) ||
      claudeGeneration !== this.claudeFetchGeneration
    ) {
      return
    }
    this.rememberClaudeAuthSnapshot(claudeAuthPreparation, claudeGeneration, claudeTarget)
    // After the snapshot: statusLine posts are dropped until one names the selected account.
    if (!oauthEnabled || !this.isClaudeOAuthUsageEnabled()) {
      this.updateState({ ...this.state, claude: this.claudeUsageWithoutOAuth() })
      return
    }
    const claudeProvenance = claudeAuthPreparation?.provenance ?? 'system'
    const previousState = this.state

    this.updateState({
      ...previousState,
      claude: this.withFetchingStatus(previousState.claude, 'claude')
    })

    await this.watchHostCredential(
      'claude',
      claudeTarget.runtime,
      this.lastClaudeAuthSnapshot?.configDir,
      claudeSignal
    )
    if (
      signal.aborted ||
      (!allowDisabled && (claudeProviderSignal.aborted || !this.isProviderUsageEnabled('claude')))
    ) {
      return
    }
    const claude = await import('../providers/claude/claude-active-usage-fetch')
      .then(({ fetchActiveClaudeRateLimits }) =>
        claudeSignal.aborted
          ? providerDisabledUsageSnapshot('claude')
          : fetchActiveClaudeRateLimits({
              authPreparation: claudeAuthPreparation,
              allowPtyFallback: this.shouldAllowClaudePtyFallback(claudeAuthPreparation),
              allowUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
              networkProxySettings: this.networkProxySettingsResolver?.(),
              signal: claudeSignal
            })
      )
      .catch((err): ProviderRateLimits => ({
        provider: 'claude',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Unknown error',
        status: 'error'
      }))

    if (
      signal.aborted ||
      (!allowDisabled && (claudeProviderSignal.aborted || !this.isProviderUsageEnabled('claude')))
    ) {
      return
    }

    const latestClaudeAuthPreparation = await this.claudeAuthPreparationResolver?.(claudeTarget)
    if (
      signal.aborted ||
      (!allowDisabled && (claudeProviderSignal.aborted || !this.isProviderUsageEnabled('claude')))
    ) {
      return
    }
    const latestClaudeProvenance = latestClaudeAuthPreparation?.provenance ?? 'system'
    const shouldApplyClaude =
      claudeGeneration === this.claudeFetchGeneration &&
      claudeProvenance === latestClaudeProvenance &&
      this.isSameClaudeTarget(claudeTarget, this.claudeFetchTarget)

    if (shouldApplyClaude) {
      this.trackWatchedProviderSettlement('claude', claude)
      this.rememberUsageReadingAccount(
        'claude',
        claudeTarget,
        claudeAuthPreparation?.configDir,
        claudeProvenance
      )
    }
    this.updateState({
      ...this.state,
      claude: shouldApplyClaude
        ? this.resolveClaudeFetchApply(claude, previousState.claude)
        : this.state.claude
    })
  }
}
