import { RateLimitServiceFetchPolicy } from './service-fetch-policy'
import type { FetchAllCyclePrepared } from './full-cycle-prepared'
import type { GatedUsageProvider } from './service-types'
import { buildFullCycleStartState } from './full-cycle-start-state'
import { hasOpenCodeGoConfiguredCredential } from './provider-usage-gate'
import * as fetchers from './service-full-cycle-fetchers'
import { applyOpenCodeGoApiKeyErrorFallback } from './opencode-go-credential-fallback'
import { hasUsageData } from '../../../shared/agent-usage/display/usage-provider-windows'

export abstract class RateLimitServiceFullCyclePreparation extends RateLimitServiceFetchPolicy {
  protected async prepareFetchAllCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<FetchAllCyclePrepared | null> {
    if (signal.aborted) {
      return null
    }
    const providerSignals = this.providerUsageGate.captureAllSignals()
    const force = options?.force === true
    const isBlocked = (p: GatedUsageProvider): boolean =>
      providerSignals[p].aborted || !this.isProviderUsageEnabled(p)
    const claudeDisabledAtStart = isBlocked('claude')
    const opencodeGen0 = this.opencodeFetchGeneration
    const claudeTarget = this.claudeFetchTarget
    const claudeGeneration = this.claudeFetchGeneration
    const claudeAuthPreparation = claudeDisabledAtStart
      ? undefined
      : await this.claudeAuthPreparationResolver?.(claudeTarget)
    if (signal.aborted) {
      return null
    }
    if (!claudeDisabledAtStart && !isBlocked('claude')) {
      this.rememberClaudeAuthSnapshot(claudeAuthPreparation, claudeGeneration, claudeTarget)
    }
    const claudeProvenance = claudeAuthPreparation?.provenance ?? 'system'
    const shouldSkipProbe = (provider: 'opencode-go'): boolean =>
      providerSignals[provider].aborted ||
      this.providerUsageGate.isConfiguredOnlyPreSkipped(
        provider,
        this.providerUsageGate.getPolicy(provider, this.usageViewers > 0),
        force
      )
    const opencodeBlockedBeforeProbe = shouldSkipProbe('opencode-go')
    const openCodeGoConfig = opencodeBlockedBeforeProbe
      ? fetchers.EMPTY_OPENCODE_GO_CONFIG
      : await this.resolveOpenCodeGoConfig()
    if (signal.aborted) {
      return null
    }
    const generationChanged =
      claudeGeneration !== this.claudeFetchGeneration ||
      opencodeGen0 !== this.opencodeFetchGeneration
    if (generationChanged) {
      this.fullFetchQueued ??= { force: options?.force ?? false }
      return null
    }
    const settleCredentialProbe = (
      provider: 'opencode-go',
      skipped: boolean,
      hasCredential: boolean
    ): boolean =>
      !skipped &&
      !isBlocked(provider) &&
      this.providerUsageGate.settleConfiguredOnlySkip(
        provider,
        this.usageViewers > 0,
        hasCredential
      )
    const opencodeMissingCredential = settleCredentialProbe(
      'opencode-go',
      opencodeBlockedBeforeProbe,
      hasOpenCodeGoConfiguredCredential(openCodeGoConfig)
    )
    const claudeDisabled = claudeDisabledAtStart || isBlocked('claude')
    const opencodeSkipped =
      opencodeBlockedBeforeProbe || opencodeMissingCredential || isBlocked('opencode-go')
    const previousState = this.state
    const opencodeConfigChanged = this.advanceConfigHash(
      'lastOpencodeConfigHash',
      'opencodeFetchGeneration',
      opencodeSkipped,
      () => fetchers.hashOpenCodeGoConfig(openCodeGoConfig)
    )
    const opencodeGeneration = this.opencodeFetchGeneration
    this.updateState(
      buildFullCycleStartState({
        previousState,
        claude: claudeDisabled
          ? previousState.claude
          : this.claudeStateAtCycleStart(previousState.claude),
        opencodeSkipped,
        opencodeMissingCredential:
          opencodeMissingCredential ||
          (this.providerUsageGate.isMissingCredentialSkip('opencode-go', this.usageViewers > 0) &&
            !(previousState.opencodeGo && hasUsageData(previousState.opencodeGo))),
        opencodeConfigChanged,
        withFetchingStatus: (limits, provider) => this.withFetchingStatus(limits, provider)
      })
    )
    // Live display does not waive automated Retry-After gates.
    const claudeFetchGated =
      claudeDisabled ||
      !this.isClaudeOAuthUsageEnabled() ||
      claudeGeneration !== this.claudeFetchGeneration ||
      (!options?.force && this.shouldSkipAutomatedFetch('claude', previousState.claude))
    // A Retry-After hold can expire during preparation, so pace the read from here.
    if (
      !claudeFetchGated &&
      !options?.force &&
      previousState.claude?.usageMetadata?.retryAtMs !== undefined
    ) {
      this.lastActiveFailureRetryAtByProvider.claude = Date.now()
    }
    const claudeWatch = {
      gated: claudeFetchGated,
      runtime: claudeTarget.runtime,
      configDir: this.lastClaudeAuthSnapshot?.configDir,
      signal: providerSignals.claude
    }
    if (await this.credentialChangeWatcher.watchFullCycleHost(claudeWatch, signal)) {
      return null
    }
    const { resultsPromise } = fetchers.startFullCycleProviderFetches({
      force,
      previousState,
      cycleSignal: signal,
      providerSignals,
      claudeFetchSignal: AbortSignal.any([
        signal,
        this.claudeUsageAbortController.signal,
        providerSignals.claude
      ]),
      networkProxySettings: this.networkProxySettingsResolver?.(),
      claudeDisabled,
      claudeFetchGated,
      claudeAuthPreparation,
      allowClaudePtyFallback: this.shouldAllowClaudePtyFallback(claudeAuthPreparation),
      allowClaudeUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
      opencodeSkipped,
      openCodeGoApiKey: openCodeGoConfig.apiKey,
      openCodeGoCookie: openCodeGoConfig.sessionCookie,
      openCodeGoWorkspaceIdOverride: openCodeGoConfig.workspaceIdOverride,
      onOpenCodeGoApiKeyResolved: (resolution) => {
        // A credential change invalidates stale in-flight presence results.
        if (
          opencodeGeneration !== this.opencodeFetchGeneration ||
          providerSignals['opencode-go'].aborted
        ) {
          return
        }
        // An undecryptable or briefly unreadable saved key still counts, so the bar stays up.
        this.openCodeGoApiKeyConfigured =
          resolution.status === 'found' ||
          openCodeGoConfig.apiKeyError !== null ||
          openCodeGoConfig.apiKeyReadSkipped
      },
    })
    const results = await resultsPromise
    if (signal.aborted) {
      return null
    }
    applyOpenCodeGoApiKeyErrorFallback(results[1], opencodeSkipped, openCodeGoConfig)
    return {
      claudeTarget,
      claudeGeneration,
      claudeAuthPreparation,
      claudeProvenance,
      previousState,
      opencodeConfigChanged,
      opencodeGeneration,
      opencodeSkipped,
      claudeFetchGated,
      providerSignals,
      results
    }
  }
}
