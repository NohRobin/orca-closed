import { RateLimitServicePolling } from './service-polling'
import { runInactiveClaudeAccountsCoordinator } from './service-inactive-claude-fetch'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export abstract class RateLimitServiceInactiveAccounts extends RateLimitServicePolling {
  protected abstract claudeReadsByHome(): Map<string, Promise<ProviderRateLimits>>

  async fetchInactiveClaudeAccountsOnOpen(nativeChatPreview = false, force = false): Promise<void> {
    await runInactiveClaudeAccountsCoordinator(
      {
        isEnabled: (preview) =>
          this.isClaudeOAuthUsageEnabled() &&
          (preview
            ? this.providerUsageGate.getPolicy('claude', false, true) !== 'disabled'
            : this.isProviderUsageEnabled('claude')),
        isStopped: () => this.publicationStopped,
        getLastFetchAt: () => this.lastInactiveClaudeFetchAt,
        setLastFetchAt: (at) => {
          this.lastInactiveClaudeFetchAt = at
        },
        pruneState: () => this.pruneInactiveClaudeState(),
        resolveAccounts: () => this.inactiveClaudeAccountsResolver?.() ?? [],
        isCurrentAccount: (id) => this.isCurrentInactiveClaudeAccount(id),
        isRetryAfterActive: (limits) => this.isRetryAfterActive(limits),
        getGeneration: () => this.inactiveClaudeAccountsGeneration,
        beginCycle: () => {
          const controller = this.beginFetchCycle()
          return { controller, signal: this.claudeUsageFetchSignal(controller.signal) }
        },
        finishCycle: (controller) => this.finishFetchCycle(controller),
        readsByHome: () => this.claudeReadsByHome(),
        allowUsagePanelSupplement: () => this.shouldAllowClaudeUsagePanelSupplement(),
        networkProxySettings: () => this.networkProxySettingsResolver?.(),
        rejectedTokens: this.inactiveClaudeRejectedTokens,
        cache: this.inactiveClaudeCache,
        fetching: this.inactiveClaudeFetching,
        mergeFetch: (fresh, before, current, startedAt) =>
          this.mergeInactiveClaudeFetch(fresh, before, current, startedAt),
        recordReading: (limits, accountId) => this.recordUsageReading(limits, accountId),
        pushToRenderer: () => this.pushToRenderer(),
        getActivePass: () => this.inactiveClaudeActivePass,
        setActivePass: (pass) => {
          this.inactiveClaudeActivePass = pass
        },
        takeQueuedForce: () => {
          const queued = this.inactiveClaudeQueuedForce
          this.inactiveClaudeQueuedForce = null
          return queued
        },
        setQueuedForce: (queued) => {
          this.inactiveClaudeQueuedForce = queued
        }
      },
      nativeChatPreview,
      force
    )
  }

  evictInactiveClaudeCache(accountId: string): void {
    this.inactiveClaudeAccountsGeneration += 1
    this.inactiveClaudeCache.delete(accountId)
    this.inactiveClaudeFetching.delete(accountId)
    this.pushToRenderer()
  }

  protected pruneInactiveClaudeState(): void {
    this.pruneInactiveMap(
      this.inactiveClaudeAccountsResolver?.(),
      this.inactiveClaudeCache,
      this.inactiveClaudeFetching
    )
  }
}
