import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { RateLimitServiceProviderCycles } from './service-provider-cycles'
import { applyOpenCodeGoApiKeyErrorFallback } from './opencode-go-credential-fallback'

/** Dedicated single-provider explicit refreshes (used by Settings > Accounts) that bypass hidden-surface gating when forced. */
export abstract class RateLimitServiceExplicitProviderCycles extends RateLimitServiceProviderCycles {
  protected async runFetchOpenCodeGoOnlyCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<void> {
    if (signal.aborted) {
      return
    }
    if (!options?.force && !this.isProviderUsageEnabled('opencode-go')) {
      return
    }
    const opencodeProviderSignal = this.providerUsageAbortSignal('opencode-go')
    const opencodeSignal = options?.force
      ? signal
      : AbortSignal.any([signal, opencodeProviderSignal])
    const opencodeGeneration = this.opencodeFetchGeneration
    const openCodeGoConfig = await this.resolveOpenCodeGoConfig()
    if (
      signal.aborted ||
      opencodeGeneration !== this.opencodeFetchGeneration ||
      (!options?.force &&
        (opencodeProviderSignal.aborted || !this.isProviderUsageEnabled('opencode-go')))
    ) {
      return
    }
    const previousState = this.state
    this.updateState({
      ...previousState,
      opencodeGo: this.withFetchingStatus(previousState.opencodeGo, 'opencode-go')
    })

    const settled: PromiseSettledResult<ProviderRateLimits> =
      await import('../providers/opencode-go/opencode-go-usage-source-selection')
        .then(({ fetchOpenCodeGoUsage }) =>
          fetchOpenCodeGoUsage({
            settingsApiKey: openCodeGoConfig.apiKey,
            onApiKeyResolved: (resolution) => {
              if (
                opencodeGeneration !== this.opencodeFetchGeneration ||
                (!options?.force && opencodeProviderSignal.aborted)
              ) {
                return
              }
              this.openCodeGoApiKeyConfigured =
                resolution.status === 'found' ||
                openCodeGoConfig.apiKeyError !== null ||
                openCodeGoConfig.apiKeyReadSkipped
            },
            cookie: openCodeGoConfig.sessionCookie,
            force: options?.force,
            workspaceIdOverride: openCodeGoConfig.workspaceIdOverride || undefined,
            networkProxySettings: this.networkProxySettingsResolver?.(),
            signal: opencodeSignal
          })
        )
        .then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason) => ({ status: 'rejected' as const, reason })
        )
    if (
      signal.aborted ||
      opencodeGeneration !== this.opencodeFetchGeneration ||
      (!options?.force &&
        (opencodeProviderSignal.aborted || !this.isProviderUsageEnabled('opencode-go')))
    ) {
      return
    }
    applyOpenCodeGoApiKeyErrorFallback(settled, false, openCodeGoConfig)
    const opencodeGo: ProviderRateLimits =
      settled.status === 'fulfilled'
        ? settled.value
        : {
            provider: 'opencode-go',
            session: null,
            weekly: null,
            monthly: null,
            updatedAt: Date.now(),
            error: settled.reason instanceof Error ? settled.reason.message : 'Unknown error',
            status: 'error'
          }
    this.trackActiveFailureStreak('opencode-go', opencodeGo)
    this.updateState({
      ...this.state,
      opencodeGo: this.applyStalePolicy(opencodeGo, previousState.opencodeGo)
    })
  }
}
