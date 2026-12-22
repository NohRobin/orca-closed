import type { RateLimitState } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { AccountUsageUpdate } from '../../../shared/agent-usage/rate-limits/rate-limit-usage-updates'
import { AccountUsagePublication } from './account-usage-publication'
import { RateLimitServiceReadings } from './service-readings'

export type AccountStreamUsage = { rateLimits: RateLimitState; usageRevision: number }

export abstract class RateLimitServicePublication extends RateLimitServiceReadings {
  protected stateListeners = new Set<(state: AccountStreamUsage) => void>()
  private readonly usageRevisionListeners = new Set<() => void>()
  protected readonly usagePublication = new AccountUsagePublication()
  accountUsageDeltasEnabled = () => false

  setAccountUsageDeltasEnabled(read: () => boolean): void {
    this.accountUsageDeltasEnabled = read
  }

  private publicationPending = false
  private publicationInFlight: Promise<void> | null = null
  protected publicationStopped = false
  private usageClaudeGeneration = this.claudeFetchGeneration
  private usageMutationRevision = 0
  private lastSwitchState: readonly unknown[] = []

  cachedUsageRevision(): number {
    return this.usageMutationRevision
  }

  onStateChange(listener: (state: AccountStreamUsage) => void): () => void {
    this.stateListeners.add(listener)
    return () => {
      this.stateListeners.delete(listener)
    }
  }

  onUsageChange(listener: Parameters<AccountUsagePublication['subscribe']>[0]): () => void {
    return this.usagePublication.subscribe(listener)
  }

  onUsageRevision(listener: () => void): () => void {
    this.usageRevisionListeners.add(listener)
    return () => this.usageRevisionListeners.delete(listener)
  }

  private bumpUsageRevision(): void {
    this.usageMutationRevision += 1
    if (!this.publicationStopped) {
      for (const listener of this.usageRevisionListeners) {
        try {
          listener()
        } catch {}
      }
    }
  }

  protected abstract getStateForAccountStream(): Promise<AccountStreamUsage>

  protected pushToRenderer(): void {
    const prev = this.lastSwitchState
    const next = [this.state, this.state.claude]
    this.lastSwitchState = next
    // Advance on switchable slot changes or direct cache/roster pushes, not no-change updateState().
    if (!prev.length || prev[0] === next[0] || prev[1] !== next[1]) {
      this.bumpUsageRevision()
    }
    if (this.publicationStopped) {
      return
    }
    this.publicationPending = true
    this.schedulePublication()
  }

  protected publishAccountUsage(update: AccountUsageUpdate, includeLegacyStream = false): void {
    if (update.provider === 'claude') {
      this.bumpUsageRevision()
    }
    if (!this.accountUsageDeltasEnabled()) {
      if (includeLegacyStream) {
        this.pushToRenderer()
      }
      return
    }
    if (this.publicationStopped || (!this.mainWindow && !this.usagePublication.hasListeners)) {
      return
    }
    this.discardStaleUsage()
    this.usagePublication.queue(update, includeLegacyStream)
    this.schedulePublication()
  }

  protected flushDesktopUsage(): void {
    this.discardStaleUsage()
    if (!this.accountUsageDeltasEnabled()) {
      this.usagePublication.clearDesktop()
    } else if (!this.publicationPending) {
      this.usagePublication.flushDesktop(this.mainWindow)
    }
  }

  private discardStaleUsage(): void {
    if (this.usageClaudeGeneration !== this.claudeFetchGeneration) {
      this.usagePublication.clear()
      this.usageClaudeGeneration = this.claudeFetchGeneration
    }
  }

  private schedulePublication(): void {
    if (!this.publicationInFlight) {
      this.publicationInFlight = Promise.resolve().then(() => this.publishLatestState())
      void this.publicationInFlight.catch((error: unknown) =>
        console.warn('[rate-limits] Failed to publish usage state', error)
      )
    }
  }

  private async publishLatestState(): Promise<void> {
    try {
      while (
        !this.publicationStopped &&
        (this.publicationPending || this.usagePublication.pending)
      ) {
        this.discardStaleUsage()
        if (!this.publicationPending) {
          if (!this.usagePublication.pending) {
            break
          }
          if (this.accountUsageDeltasEnabled()) {
            this.usagePublication.publish(this.mainWindow)
          } else {
            this.usagePublication.clear()
            this.publicationPending = true
          }
          continue
        }
        this.publicationPending = false
        if (
          !this.stateListeners.size &&
          !this.publishStateToWindows &&
          (!this.mainWindow || this.mainWindow.isDestroyed())
        ) {
          continue
        }
        const claudeGeneration = this.claudeFetchGeneration
        let state: AccountStreamUsage
        try {
          state = await this.getStateForAccountStream()
        } catch (error) {
          if (
            !this.publicationStopped &&
            (this.publicationPending || this.usagePublication.pending)
          ) {
            continue
          }
          if (!this.publicationStopped) {
            this.flushDesktopUsage()
          }
          throw error
        }
        if (this.publicationStopped) {
          break
        }
        // Usage-only updates can progress, but account switches invalidate snapshot attribution.
        if (claudeGeneration !== this.claudeFetchGeneration) {
          this.publicationPending = true
          continue
        }
        this.usagePublication.discardCoveredBySnapshot(state.usageRevision)
        for (const listener of this.stateListeners) {
          try {
            listener(state)
          } catch {
            // One failing listener must not interrupt delivery.
          }
        }
        if (this.publishStateToWindows) {
          this.publishStateToWindows(state.rateLimits)
        } else if (this.mainWindow && !this.mainWindow.isDestroyed()) {
          this.mainWindow.webContents.send('rateLimits:update', state.rateLimits)
        }
      }
    } finally {
      this.publicationInFlight = null
    }
  }
}
