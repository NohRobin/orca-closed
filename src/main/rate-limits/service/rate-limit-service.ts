import type { BrowserWindow } from 'electron'
import { RateLimitServiceTargetUsageRead } from './service-target-usage-read'
import { bindRateLimitWindowListeners } from './service-window-lifecycle'
import {
  MIN_REFETCH_MS,
  type ClaudeAuthPreparationResolver,
  type OpenCodeGoRateLimitConfig,
  type ClaudeOAuthUsageEnabledResolver,
  type ProviderUsagePolicyResolver
} from './service-types'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import {
  type ClaudeAccountSelectionTarget,
  normalizeClaudeAccountSelectionTarget
} from '../../claude-accounts/selection/runtime-selection'
import type { InactiveClaudeAccount } from '../providers/claude/claude-managed-account-usage'
import type { RateLimitState } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import type { AccountStreamUsage } from './service-publication'

export class RateLimitService extends RateLimitServiceTargetUsageRead {
  private lastOwnerReturnAt = Number.NEGATIVE_INFINITY

  refreshOnOwnerReturn(): Promise<void> {
    const now = Date.now()
    const elapsed = now - this.lastOwnerReturnAt
    // Admit and restamp after a backward clock change.
    if (elapsed >= 0 && elapsed < MIN_REFETCH_MS) {
      return Promise.resolve()
    }
    this.lastOwnerReturnAt = now
    return this.refreshIfWatched()
  }

  setClaudeAuthPreparationResolver(resolver: ClaudeAuthPreparationResolver): void {
    this.claudeAuthPreparationResolver = resolver
  }

  setClaudeFetchTarget(target?: ClaudeAccountSelectionTarget): void {
    const next = normalizeClaudeAccountSelectionTarget(target)
    if (!this.isSameClaudeTarget(this.claudeFetchTarget, next)) {
      this.credentialChangeWatcher.clear('claude')
    }
    this.claudeFetchTarget = next
  }

  setOpenCodeGoConfigResolver(
    resolver: () => OpenCodeGoRateLimitConfig,
    apiKeyResolver?: () => string | null | Promise<string | null>
  ): void {
    this.openCodeGoConfigResolver = resolver
    this.openCodeGoApiKeyResolver = apiKeyResolver ?? null
  }
  setClaudeOAuthUsageEnabledResolver(resolver: ClaudeOAuthUsageEnabledResolver): void {
    this.claudeOAuthUsageEnabledResolver = resolver
  }

  // Retain only readings actually received from the terminal feed.
  discardClaudeOAuthUsage(): void {
    this.claudeUsageAbortController.abort()
    this.claudeUsageAbortController = new AbortController()
    this.claudeFetchGeneration += 1
    this.inactiveClaudeAccountsGeneration += 1
    this.inactiveClaudeCache.clear()
    this.inactiveClaudeFetching.clear()
    this.lastInactiveClaudeFetchAt = 0
    this.lastClaudeCheckCompletedAt = null
    this.activeFailureStreakByProvider.claude = 0
    this.providerUsageGate.clearSuspendedReading('claude')
    if (!this.isProviderUsageEnabled('claude')) {
      this.updateState({ ...this.state, claude: providerDisabledUsageSnapshot('claude') })
      return
    }
    this.updateState({ ...this.state, claude: this.claudeUsageWithoutOAuth() })
    if (!this.lastClaudeAuthSnapshot) {
      void this.fetchClaudeOnly({ force: true })
    }
  }

  setProviderUsagePolicyResolver(resolver: ProviderUsagePolicyResolver): void {
    this.providerUsageGate.setProviderUsagePolicyResolver(resolver)
    this.reconcileProviderUsage()
  }

  setNetworkProxySettingsResolver(resolver: () => NetworkProxySettings): void {
    this.networkProxySettingsResolver = resolver
  }

  setInactiveClaudeAccountsResolver(resolver: () => InactiveClaudeAccount[]): void {
    this.inactiveClaudeAccountsResolver = resolver
    this.inactiveClaudeAccountsGeneration += 1
  }

  attach(mainWindow: BrowserWindow, publishToWindows?: (state: RateLimitState) => void): void {
    this.detachWindowListeners?.()
    this.mainWindow = mainWindow
    this.publishStateToWindows = publishToWindows ?? null
    const onResume = (allowVisibleBootstrap = false): void => {
      this.flushDesktopUsage()
      this.syncPollTimer()
      void this.refreshIfWatched({ allowVisibleBootstrap })
    }
    const detach = bindRateLimitWindowListeners(mainWindow, {
      onFocus: () => onResume(false),
      onVisible: () => onResume(true),
      onPause: () => this.syncPollTimer(),
      onClosed: () => {
        if (this.detachWindowListeners === detach) {
          this.detachWindowListeners = null
        }
        if (this.mainWindow === mainWindow) {
          this.mainWindow = null
          this.usagePublication.clearDesktop()
          this.syncPollTimer()
        }
      }
    })
    this.detachWindowListeners = detach
    this.syncPollTimer()
    this.scheduleDeferredStartupRefresh()
  }

  /** Counts a paired client's usage stream so polls run without a focused window; returns its release. */
  addUsageViewer(): () => void {
    const hadViewer = this.usageViewers > 0
    this.usageViewers += 1
    if (!hadViewer) {
      // Queue a follow-up cycle only if connecting this viewer actually re-enabled a provider.
      const { sharedReEnabled } = this.reconcileProviderUsageInternal({ triggerRefresh: false })
      const now = Date.now()
      if (
        sharedReEnabled &&
        this.isFetching &&
        this.getActiveWindowRefreshPlan(now).kind !== 'none'
      ) {
        this.fullFetchQueued ??= { force: false }
      }
      this.syncPollTimer()
    }
    let released = false
    return () => {
      if (!released) {
        released = true
        if (--this.usageViewers === 0) {
          this.reconcileProviderUsage()
        }
      }
    }
  }

  start(options: { fetchImmediately?: boolean } = {}): void {
    this.publicationStopped = false
    this.pollScheduler.start()
    if (options.fetchImmediately !== false) {
      this.clearDeferredStartupRefresh()
      void this.fetchAll()
    } else {
      if (this.mainWindow || this.usageViewers > 0) {
        this.scheduleDeferredStartupRefresh()
      }
      // Passive terminal usage needs account attribution even without a usage viewer.
      if (this.isProviderUsageEnabled('claude') && !this.isClaudeOAuthUsageEnabled()) {
        void this.fetchClaudeOnly({ force: true })
      }
    }
    this.syncPollTimer()
  }

  stop(): void {
    this.publicationStopped = true
    this.usagePublication.clear()
    this.abortActiveFetchCycle()
    this.clearQueuedFetches()
    this.inactiveClaudeFetching.clear()
    this.resolveAndClearFetchIdleWaiters()
    this.stopTimer()
    this.clearDeferredStartupRefresh()
    this.detachWindowListeners?.()
    this.detachWindowListeners = null
    this.mainWindow = null
    this.readingsStore?.stop()
  }

  async getState(): Promise<RateLimitState> {
    return (await this.getStateForAccountStream()).rateLimits
  }

  getStateForAccountStream(): Promise<AccountStreamUsage> {
    this.pruneInactiveClaudeState()
    return Promise.resolve({
      usageRevision: this.usagePublication.revision,
      rateLimits: {
        ...this.state,
        opencodeGoApiKeyConfigured: this.openCodeGoApiKeyConfigured,
        claudeTarget: this.claudeFetchTarget,
        inactiveClaudeAccounts: this.buildInactiveArray(
          this.inactiveClaudeCache,
          this.inactiveClaudeFetching
        )
      }
    })
  }
}
