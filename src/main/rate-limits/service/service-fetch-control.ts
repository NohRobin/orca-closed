import { RateLimitServicePublication } from './service-publication'

export abstract class RateLimitServiceFetchControl extends RateLimitServicePublication {
  protected waitForFetchIdle(): Promise<void> {
    if (
      !this.isFetching &&
      !this.fullFetchQueued &&
      !this.claudeOnlyFetchQueued &&
      !this.openCodeGoOnlyFetchQueued
    ) {
      return Promise.resolve()
    }
    // Explicit refresh waits for its queued follow-up cycle so loading cannot stop at the earlier poll.
    return new Promise((resolve, reject) => {
      this.fetchIdleWaiters.push({ resolve, reject })
    })
  }

  protected resolveFetchIdleWaiters(): void {
    if (
      this.isFetching ||
      this.fullFetchQueued ||
      this.claudeOnlyFetchQueued ||
      this.openCodeGoOnlyFetchQueued
    ) {
      return
    }
    const waiters = this.fetchIdleWaiters
    this.fetchIdleWaiters = []
    for (const { resolve } of waiters) {
      resolve()
    }
  }

  protected beginFetchCycle(): AbortController {
    const controller = new AbortController()
    this.activeFetchAbortControllers.add(controller)
    return controller
  }

  protected finishFetchCycle(controller: AbortController): void {
    this.activeFetchAbortControllers.delete(controller)
  }

  protected async runWithFetchAbortSignal(
    fn: (signal: AbortSignal) => Promise<void>
  ): Promise<AbortSignal> {
    const controller = this.beginFetchCycle()
    try {
      await fn(controller.signal)
      return controller.signal
    } finally {
      this.finishFetchCycle(controller)
    }
  }

  protected abortActiveFetchCycle(): void {
    for (const controller of this.activeFetchAbortControllers) {
      controller.abort()
    }
    this.activeFetchAbortControllers.clear()
  }

  protected clearQueuedFetches(): void {
    this.clearSharedQueuedFetches()
    this.inactiveClaudeQueuedForce?.deferred.resolve()
    this.inactiveClaudeQueuedForce = null
  }

  protected clearSharedQueuedFetches(): void {
    this.fullFetchQueued = null
    this.claudeOnlyFetchQueued = false
    this.openCodeGoOnlyFetchQueued = false
  }

  protected resolveAndClearFetchIdleWaiters(): void {
    const waiters = this.fetchIdleWaiters
    this.fetchIdleWaiters = []
    for (const { resolve } of waiters) {
      resolve()
    }
  }
}
