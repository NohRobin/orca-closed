import { RateLimitServiceExplicitProviderCycles } from './service-explicit-provider-cycles'
import { MIN_REFETCH_MS } from './service-types'

type FetchCycle = (signal: AbortSignal) => Promise<void>
type BooleanQueuedFlag = 'openCodeGoOnlyFetchQueued'

export abstract class RateLimitServiceFetchQueue extends RateLimitServiceExplicitProviderCycles {
  protected onFetchQueueSettled(): void {}

  protected async fetchAll(options?: { force?: boolean; startedAt?: number }): Promise<void> {
    if (this.isFetching) {
      if (options?.force) {
        this.fullFetchQueued = { force: true }
        return this.waitForFetchIdle()
      }
      return
    }
    const startedAt = options?.startedAt ?? Date.now()
    this.pollScheduler.markRegularPoll(startedAt)
    for (const provider of ['claude'] as const) {
      if (
        this.state[provider]?.status === 'error' &&
        (options?.force || !this.shouldSkipAutomatedFetch(provider, this.state[provider])) &&
        this.lastActiveFailureRetryAtByProvider[provider] > 0
      ) {
        this.lastActiveFailureRetryAtByProvider[provider] = startedAt
      }
    }
    // Only user-forced refreshes bypass Retry-After.
    return this.runFetchQueue((signal) =>
      this.runFetchAllCycle(signal, { force: options?.force ?? false })
    )
  }

  private fetchGatedProvider(
    flag: 'claudeOnlyFetchQueued',
    run: FetchCycle,
    options?: { force?: boolean; allowDisabled?: boolean }
  ): Promise<void> {
    if (this.isFetching) {
      if (options?.force) {
        if (this[flag] !== 'allow-disabled') {
          this[flag] = options.allowDisabled ? 'allow-disabled' : 'gated'
        }
        return this.waitForFetchIdle()
      }
      return Promise.resolve()
    }
    return this.runFetchQueue(run)
  }

  protected fetchClaudeOnly(options?: { force?: boolean; allowDisabled?: boolean }): Promise<void> {
    return this.fetchGatedProvider(
      'claudeOnlyFetchQueued',
      (s) =>
        this.runFetchClaudeOnlyCycle(s, {
          force: options?.force ?? false,
          allowDisabled: options?.allowDisabled ?? false
        }),
      options
    )
  }

  private fetchQueuedProvider(
    flag: BooleanQueuedFlag,
    run: FetchCycle,
    force?: boolean
  ): Promise<void> {
    if (this.isFetching) {
      if (force) {
        this[flag] = true
        return this.waitForFetchIdle()
      }
      return Promise.resolve()
    }
    return this.runFetchQueue(run)
  }

  protected fetchOpenCodeGoOnly(options?: { force?: boolean }): Promise<void> {
    return this.fetchQueuedProvider(
      'openCodeGoOnlyFetchQueued',
      (s) => this.runFetchOpenCodeGoOnlyCycle(s, { force: options?.force ?? false }),
      options?.force
    )
  }

  protected isWithinRefetchLimit(since: number): boolean {
    const elapsed = Date.now() - since
    return elapsed >= 0 && elapsed < MIN_REFETCH_MS
  }

  private async runFetchQueue(first: FetchCycle): Promise<void> {
    this.isFetching = true
    try {
      let cycle: FetchCycle | null = first
      while (cycle) {
        const signal = await this.runWithFetchAbortSignal(cycle)
        if (signal.aborted) {
          break
        }
        // Re-read every flag after each cycle: a request can queue while any cycle runs.
        cycle = this.takeQueuedFetchCycle()
      }
      this.fetchThrewAt = 0
    } catch (error) {
      this.fetchThrewAt = Date.now()
      const waiters = this.fetchIdleWaiters
      this.fetchIdleWaiters = []
      for (const { reject } of waiters) {
        reject(error)
      }
      throw error
    } finally {
      this.isFetching = false
      // A request queued after stop() or before a throw would otherwise strand its waiters.
      this.clearSharedQueuedFetches()
      this.resolveFetchIdleWaiters()
      this.onFetchQueueSettled()
    }
  }

  private takeQueuedFetchCycle(): FetchCycle | null {
    if (this.fullFetchQueued) {
      const options = this.fullFetchQueued
      this.fullFetchQueued = null
      return (signal) => this.runFetchAllCycle(signal, options)
    }
    if (this.claudeOnlyFetchQueued) {
      const allowDisabled = this.claudeOnlyFetchQueued === 'allow-disabled'
      this.claudeOnlyFetchQueued = false
      return (signal) => this.runFetchClaudeOnlyCycle(signal, { force: true, allowDisabled })
    }
    if (this.openCodeGoOnlyFetchQueued) {
      this.openCodeGoOnlyFetchQueued = false
      return (signal) => this.runFetchOpenCodeGoOnlyCycle(signal, { force: true })
    }
    return null
  }
}
