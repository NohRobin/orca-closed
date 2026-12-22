import { RateLimitServiceFetchQueue } from './service-fetch-queue'
import {
  collectActiveProviderStates,
  computeNextFailureRetryAt,
  dueScheduledFailureRetryProviders,
  failureRetryThrottleMs,
  planActiveWindowRefresh
} from './service-poll-scheduler'
import {
  canBootstrapVisibleRateLimitWindow,
  isWatchedRateLimitWindow
} from './service-window-lifecycle'
import {
  DEFERRED_STARTUP_ACTIVE_REFRESH_MS,
  normalizePollingInterval,
  type ActiveProviderState,
  type ActiveRateLimitProvider,
  type ActiveWindowRefreshPlan
} from './service-types'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

export abstract class RateLimitServicePolling extends RateLimitServiceFetchQueue {
  setPollingInterval(ms: number): void {
    this.pollInterval = normalizePollingInterval(ms)
    this.pollScheduler.clear()
    this.pollScheduler.markRegularPoll(Date.now())
    this.syncPollTimer()
  }

  protected override onFetchQueueSettled(): void {
    this.syncPollTimer()
  }

  protected syncPollTimer(): void {
    this.pollScheduler.sync({
      isStopped: () => this.publicationStopped,
      isWatched: () => this.shouldBackgroundPoll(),
      pollInterval: this.pollInterval,
      nextFailureRetryAt: (now) =>
        computeNextFailureRetryAt({
          now,
          fetchThrewAt: this.fetchThrewAt,
          isWithinRefetchLimit: (since) => this.isWithinRefetchLimit(since),
          activeProviders: this.getActiveProviderState(),
          isRetryAfterActive: (limits) => this.isRetryAfterActive(limits),
          shouldSkipAutomatedFetch: (provider, limits) =>
            this.shouldSkipAutomatedFetch(provider, limits),
          isFetching: this.isFetching,
          streaks: this.activeFailureStreakByProvider,
          lastRetryAt: this.lastActiveFailureRetryAtByProvider
        }),
      onRegularPoll: () => this.fetchAll(),
      onFailureRetry: () => this.runScheduledFailureRetries(),
      resync: () => this.syncPollTimer()
    })
  }

  protected stopTimer(): void {
    this.pollScheduler.stop()
  }

  protected scheduleDeferredStartupRefresh(): void {
    this.clearDeferredStartupRefresh()
    this.deferredStartupRefreshTimer = setTimeout(() => {
      this.deferredStartupRefreshTimer = null
      void this.refreshIfWatched({ allowVisibleBootstrap: true })
    }, DEFERRED_STARTUP_ACTIVE_REFRESH_MS)
  }

  protected clearDeferredStartupRefresh(): void {
    clearTimeout(this.deferredStartupRefreshTimer ?? undefined)
    this.deferredStartupRefreshTimer = null
  }

  protected canBootstrapVisibleWindow(): boolean {
    return canBootstrapVisibleRateLimitWindow(this.mainWindow, this.getActiveProviderState())
  }

  protected shouldBackgroundPoll(): boolean {
    return isWatchedRateLimitWindow(this.usageViewers, this.mainWindow)
  }

  protected getActiveProviderState(): ActiveProviderState[] {
    return collectActiveProviderStates(
      this.state,
      (provider) => this.isProviderActiveForPolling(provider),
      this.isClaudeOAuthUsageEnabled()
    )
  }

  /** When a provider's reading was last checked; Claude counts its last completed check. */
  protected providerCheckedAt(
    provider: ActiveRateLimitProvider,
    limits: ProviderRateLimits
  ): number | null {
    return provider === 'claude' ? this.lastClaudeCheckCompletedAt : limits.updatedAt
  }

  /** Whether a failing provider's backoff allows another automatic read now. */
  protected failureRetryDue(provider: ActiveRateLimitProvider, now: number): boolean {
    const throttleMs = failureRetryThrottleMs(
      provider,
      this.activeFailureStreakByProvider[provider]
    )
    const elapsed = now - this.lastActiveFailureRetryAtByProvider[provider]
    return elapsed < 0 || elapsed >= throttleMs
  }

  protected getActiveWindowRefreshPlan(now: number): ActiveWindowRefreshPlan {
    return planActiveWindowRefresh({
      now,
      activeProviders: this.getActiveProviderState(),
      shouldSkipAutomatedFetch: (provider, limits) =>
        this.shouldSkipAutomatedFetch(provider, limits),
      providerCheckedAt: (provider, limits) => this.providerCheckedAt(provider, limits),
      isRetryAfterActive: (limits) => this.isRetryAfterActive(limits),
      failureRetryDue: (provider) => this.failureRetryDue(provider, now)
    })
  }

  protected async runActiveWindowRefreshPlan(plan: ActiveWindowRefreshPlan): Promise<void> {
    if (plan.kind === 'none' || this.isWithinRefetchLimit(this.fetchThrewAt)) {
      return
    }
    if (plan.kind === 'full') {
      const now = Date.now()
      for (const { provider: p, limits } of this.getActiveProviderState()) {
        const ready = !this.isFetching
        if (ready && limits?.status === 'error' && !this.shouldSkipAutomatedFetch(p, limits)) {
          this.lastActiveFailureRetryAtByProvider[p] = now
        }
      }
      await this.fetchAll({ startedAt: now })
      return
    }
    const sharedProviders = plan.providers
    if (sharedProviders.length === 0 || this.isFetching) {
      return
    }
    const now = Date.now()
    sharedProviders.forEach((provider) => {
      this.lastActiveFailureRetryAtByProvider[provider] = now
    })
    const singleFetchers: Partial<Record<ActiveRateLimitProvider, () => Promise<void>>> = {
      claude: () => this.fetchClaudeOnly()
    }
    for (const provider of sharedProviders) {
      await singleFetchers[provider]?.()
    }
  }

  reconcileProviderUsage(options: { triggerRefresh?: boolean } = {}): boolean {
    return this.reconcileProviderUsageInternal(options).reEnabled
  }

  protected reconcileProviderUsageInternal(
    options: { triggerRefresh?: boolean } = {}
  ): { reEnabled: boolean; sharedReEnabled: boolean } {
    const res = this.providerUsageGate.reconcileState(this.state, this.usageViewers > 0, (p) => {
      this.activeFailureStreakByProvider[p] = 0
    })
    if (res.stateChanged) {
      this.updateState(res.nextState)
    }
    this.syncPollTimer()
    if (this.shouldBackgroundPoll()) {
      const now = Date.now()
      const trigger = options.triggerRefresh !== false
      if (trigger && (res.sharedReEnabled || res.configuredOnlyChanged)) {
        if (this.isFetching) {
          if (res.configuredOnlyChanged || this.getActiveWindowRefreshPlan(now).kind !== 'none') {
            this.fullFetchQueued ??= { force: false }
          }
        } else {
          void (res.configuredOnlyChanged ? this.fetchAll() : this.refreshIfWatched()).catch(
            () => {}
          )
        }
      }
    }
    return res
  }

  private async runScheduledFailureRetries(): Promise<void> {
    if (!this.shouldBackgroundPoll() || this.publicationStopped) {
      return
    }
    const now = Date.now()
    const providers = dueScheduledFailureRetryProviders({
      activeProviders: this.getActiveProviderState(),
      isRetryAfterActive: (limits) => this.isRetryAfterActive(limits),
      shouldSkipAutomatedFetch: (p, limits) => this.shouldSkipAutomatedFetch(p, limits),
      failureRetryDue: (p) => this.failureRetryDue(p, now)
    })
    if (providers.length > 0) {
      await this.runActiveWindowRefreshPlan({ kind: 'providers', providers })
    }
  }

  protected refreshChangedCredentialProviders(isAllowed = (): boolean => true): Promise<void> {
    const canContinue = (): boolean => !this.publicationStopped && isAllowed()
    return this.credentialChangeWatcher.refreshAndDispatch({
      getLimits: (p) => this.state[p],
      canContinue,
      isEligible: (p) =>
        canContinue() &&
        this.isProviderActiveForPolling(p) &&
        (p !== 'claude' || this.isClaudeOAuthUsageEnabled()) &&
        !this.isRetryAfterActive(this.state[p]) &&
        !this.shouldSkipAutomatedFetch(p, this.state[p]),
      resetBackoff: (p, now) => {
        this.activeFailureStreakByProvider[p] = 0
        this.lastActiveFailureRetryAtByProvider[p] = now
      },
      canDeferToFullPlan: (now) =>
        !this.isFetching &&
        !this.isWithinRefetchLimit(this.fetchThrewAt) &&
        this.getActiveWindowRefreshPlan(now).kind === 'full',
      fetchProvider: () => this.fetchClaudeOnly({ force: true })
    })
  }

  protected async refreshIfWatched(options?: { allowVisibleBootstrap?: boolean }): Promise<void> {
    const isAllowed = (): boolean =>
      this.shouldBackgroundPoll() ||
      (options?.allowVisibleBootstrap === true && this.canBootstrapVisibleWindow())
    if (isAllowed()) {
      await this.refreshChangedCredentialProviders(isAllowed)
      if (!this.publicationStopped && isAllowed()) {
        await this.runActiveWindowRefreshPlan(this.getActiveWindowRefreshPlan(Date.now()))
      }
    }
  }
}
