import type { BrowserWindow } from 'electron'
import type {
  InactiveAccountUsage,
  ProviderRateLimits,
  RateLimitState,
  UsageReadingAccount
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  type ActiveRateLimitProvider,
  type InternalRateLimitState,
  type ClaudeAuthPreparationResolver,
  type OpenCodeGoRateLimitConfig,
  type ClaudeOAuthUsageEnabledResolver,
  DEFAULT_POLL_MS
} from './service-types'
import { ProviderUsageGate } from './provider-usage-gate'
import type { NormalizedClaudeAccountSelectionTarget } from '../../claude-accounts/selection/runtime-selection'
import type { InactiveClaudeAccount } from '../providers/claude/claude-managed-account-usage'
import type { ClaudeRejectedToken } from '../providers/claude/claude-usage-fetch-options'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'
import { CredentialChangeWatcher } from './credential-change-fingerprint'
import { UsagePollScheduler } from './service-poll-scheduler'

export abstract class RateLimitServiceState {
  protected state: InternalRateLimitState = {
    claude: null,
    opencodeGo: null
  }
  protected openCodeGoApiKeyConfigured = false
  protected pollInterval: number = DEFAULT_POLL_MS
  protected readonly pollScheduler = new UsagePollScheduler()
  protected deferredStartupRefreshTimer: ReturnType<typeof setTimeout> | null = null
  protected readonly credentialChangeWatcher = new CredentialChangeWatcher()
  // Coalesce focus/show/restore bursts into provider-throttled retries.
  protected lastActiveFailureRetryAtByProvider: Record<ActiveRateLimitProvider, number> = {
    claude: 0,
    'opencode-go': 0
  }
  // Failures increase activation backoff; success/unavailable resets it.
  protected activeFailureStreakByProvider: Record<ActiveRateLimitProvider, number> = {
    claude: 0,
    'opencode-go': 0
  }
  protected mainWindow: BrowserWindow | null = null
  protected publishStateToWindows: ((state: RateLimitState) => void) | null = null
  /** Paired clients streaming usage (accounts.subscribe); headless hosts have no window to watch. */
  protected usageViewers = 0
  protected detachWindowListeners: (() => void) | null = null
  protected isFetching = false
  // A thrown cycle saves no reading to pace the next automatic refresh.
  protected fetchThrewAt = 0
  protected fullFetchQueued: { force: boolean } | null = null
  protected claudeOnlyFetchQueued: false | 'gated' | 'allow-disabled' = false
  protected openCodeGoOnlyFetchQueued = false
  protected activeFetchAbortControllers = new Set<AbortController>()
  protected fetchIdleWaiters: { resolve: () => void; reject: (reason: unknown) => void }[] = []
  protected claudeFetchGeneration = 0
  protected claudeUsageAbortController = new AbortController()
  protected liveClaudeUsage: ProviderRateLimits | null = null
  // Why: cached display receipts cannot establish when the selected account was last checked.
  protected lastClaudeCheckCompletedAt: number | null = null
  // Capture account attribution once per cycle instead of rerunning auth preparation on every post.
  protected lastClaudeAuthSnapshot: {
    configDir: string | null
    home: string | undefined
    provenance: string
    readingAccount?: UsageReadingAccount
  } | null = null
  /** Where the applied host-runtime Claude readings were taken. */
  protected usageReadingAccounts: Partial<
    Record<'claude', { home: string; provenance: string }>
  > = {}
  protected opencodeFetchGeneration = 0
  protected lastOpencodeConfigHash = ''
  protected claudeAuthPreparationResolver: ClaudeAuthPreparationResolver | null = null
  protected claudeFetchTarget: NormalizedClaudeAccountSelectionTarget = {
    runtime: 'host',
    wslDistro: null
  }
  protected openCodeGoConfigResolver: (() => OpenCodeGoRateLimitConfig) | null = null
  protected openCodeGoApiKeyResolver: (() => string | null | Promise<string | null>) | null = null
  protected claudeOAuthUsageEnabledResolver: ClaudeOAuthUsageEnabledResolver | null = null
  protected readonly providerUsageGate = new ProviderUsageGate()
  protected inactiveClaudeAccountsResolver: (() => InactiveClaudeAccount[]) | null = null
  protected networkProxySettingsResolver: (() => NetworkProxySettings) | null = null
  protected inactiveClaudeCache = new Map<string, ProviderRateLimits>()
  protected claudeResetInFlight = false
  protected inactiveClaudeFetching = new Set<string>()
  protected inactiveClaudeActivePass: {
    promise: Promise<void>
    forced: boolean
    generation: number
    nativeChatPreview: boolean
    isAborted: () => boolean
  } | null = null
  protected inactiveClaudeQueuedForce: {
    nativeChatPreview: boolean
    deferred: PromiseWithResolvers<void>
  } | null = null
  protected inactiveClaudeRejectedTokens = new Map<string, ClaudeRejectedToken>()
  protected lastInactiveClaudeFetchAt = 0
  protected inactiveClaudeAccountsGeneration = 0
  constructor() {}

  protected abstract getState(): Promise<RateLimitState>
  protected abstract pushToRenderer(): void

  protected buildInactiveArray(
    cache: Map<string, ProviderRateLimits>,
    fetching: Set<string>
  ): InactiveAccountUsage[] {
    const result: InactiveAccountUsage[] = []
    for (const [accountId, limits] of cache) {
      result.push({
        accountId,
        rateLimits: limits,
        updatedAt: limits.updatedAt,
        isFetching: fetching.has(accountId)
      })
    }
    // New uncached accounts still need loading indicators.
    for (const accountId of fetching) {
      if (!cache.has(accountId)) {
        result.push({
          accountId,
          rateLimits: null,
          updatedAt: 0,
          isFetching: true
        })
      }
    }
    return result
  }

  protected rememberUsageReadingAccount(
    provider: 'claude',
    target: { runtime: 'host' | 'wsl' },
    home: string | null | undefined,
    provenance: string | null
  ): void {
    const previous = this.usageReadingAccounts[provider]
    // The same object while unchanged: its identity is how readers see the reading's source move.
    this.usageReadingAccounts[provider] =
      target.runtime !== 'host' || !home || provenance === null
        ? undefined
        : previous?.home === home && previous.provenance === provenance
          ? previous
          : { home, provenance }
  }

  protected advanceConfigHash(
    hashKey: 'lastOpencodeConfigHash',
    genKey: 'opencodeFetchGeneration',
    skipped: boolean,
    nextHash: () => string
  ): boolean {
    if (skipped) {
      return false
    }
    const next = nextHash()
    if (next === this[hashKey]) {
      return false
    }
    this[hashKey] = next
    this[genKey] += 1
    return true
  }

  protected updateState(next: InternalRateLimitState): void {
    this.state = next
    this.pushToRenderer()
  }

  protected pruneInactiveMap(
    ids: readonly { id: string }[] | undefined,
    cache: Map<string, ProviderRateLimits>,
    fetching: Set<string>
  ): void {
    const currentIds = new Set((ids ?? []).map((account) => account.id))
    for (const accountId of cache.keys()) {
      if (!currentIds.has(accountId)) {
        cache.delete(accountId)
      }
    }
    for (const accountId of fetching) {
      if (!currentIds.has(accountId)) {
        fetching.delete(accountId)
      }
    }
  }

  getAccountRefreshGenerations(): readonly [claude: number] {
    return [this.claudeFetchGeneration]
  }
}
