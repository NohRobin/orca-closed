import { usageReadError } from './target-usage-read-error'
import {
  normalizeClaudeAccountSelectionTarget,
  type NormalizedClaudeAccountSelectionTarget
} from '../../claude-accounts/selection/runtime-selection'
import type {
  ClaudeRateLimitResetResult,
  ProviderRateLimits,
  RateLimitRuntimeTarget,
  RuntimeTargetUsageProvider,
  RuntimeTargetUsageRead,
  TargetUsageReadProvider,
  UseClaudeResetGrantRequest
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { hostSystemDefaultUsageId } from '../../../shared/agent-accounts/host-system-default-usage'
import { RateLimitServiceAccountRefresh } from './service-account-refresh'

// Why: a hung WSL probe must not pin the renderer's owner usage read forever.
const TARGET_USAGE_READ_TIMEOUT_MS = 30_000

const PROVIDERS: readonly TargetUsageReadProvider[] = ['claude']

type ProviderRead = { reading: ProviderRateLimits | null; readingAccountId?: string | null }

/** Rejects at the signal's deadline while removing the listener once the race settles. */
function raceDeadline<T>(promise: Promise<T> | undefined, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) {
    return Promise.reject(signal.reason)
  }
  let onAbort: (() => void) | undefined
  const deadline = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
  })
  return Promise.race([promise ?? Promise.resolve(undefined), deadline]).finally(() => {
    if (onAbort) {
      signal.removeEventListener('abort', onAbort)
    }
  })
}

export abstract class RateLimitServiceTargetUsageRead extends RateLimitServiceAccountRefresh {
  private selectedHostClaudeAccountIdResolver: (() => string | null) | null = null

  setSelectedHostClaudeAccountIdResolver(resolver: () => string | null): void {
    this.selectedHostClaudeAccountIdResolver = resolver
  }

  async useClaudeResetGrant(
    options: UseClaudeResetGrantRequest
  ): Promise<ClaudeRateLimitResetResult> {
    if (this.publicationStopped || this.claudeResetInFlight) {
      return { outcome: this.publicationStopped ? 'staleOffer' : 'failed' }
    }
    const readSelected = this.selectedHostClaudeAccountIdResolver
    if (!readSelected) {
      return { outcome: 'staleOffer' }
    }
    const generation = this.claudeFetchGeneration
    const controller = this.beginFetchCycle()
    this.claudeResetInFlight = true
    try {
      const { executeClaudeResetGrant } =
        await import('../providers/claude/claude-reset-grant-client')
      const isStopped = (): boolean => this.publicationStopped || controller.signal.aborted
      const isChargedAccountActive = (): boolean =>
        !isStopped() &&
        this.claudeFetchTarget.runtime === 'host' &&
        options.accountId === readSelected()
      const host = { runtime: 'host' as const, wslDistro: null }
      return await executeClaudeResetGrant({
        grantId: options.grantId,
        requestId: options.requestId,
        signal: controller.signal,
        isStale: () => !isChargedAccountActive() || this.claudeFetchGeneration !== generation,
        isStopped,
        isChargedAccountActive,
        resolveAuthPreparation: () => this.claudeAuthPreparationResolver?.(host),
        getCurrentReading: () => this.usageReading('claude'),
        getNetworkProxySettings: () => this.networkProxySettingsResolver?.(),
        refreshClaude: () =>
          isStopped()
            ? Promise.resolve()
            : this.fetchClaudeOnly({ force: true, allowDisabled: true }),
        invalidateChargedAccountCache: () => {
          this.inactiveClaudeAccountsGeneration += 1
          const key = options.accountId ?? hostSystemDefaultUsageId('claude', { runtime: 'host' })
          if (key) {
            this.inactiveClaudeCache.delete(key)
          }
        },
        getState: () => this.getState()
      })
    } finally {
      this.finishFetchCycle(controller)
      this.claudeResetInFlight = false
    }
  }

  /** A WSL distro's selected-account readings; never switches this desktop's fetch target or publishes state (#42644). */
  async readUsageForRuntimeTarget(
    target: RateLimitRuntimeTarget,
    providers: readonly TargetUsageReadProvider[],
    readSelection: () => Record<RuntimeTargetUsageProvider, string | null>,
    explicit = false
  ): Promise<RuntimeTargetUsageRead> {
    // Why: the list arrives over IPC, so only known providers are read.
    const wanted = PROVIDERS.filter((p) => Array.isArray(providers) && providers.includes(p))
    const before = readSelection()
    const signal = AbortSignal.timeout(TARGET_USAGE_READ_TIMEOUT_MS)
    const readOne = (provider: TargetUsageReadProvider): Promise<ProviderRead> =>
      this.readProviderForTarget(provider, target, signal, explicit).catch(
        (error): ProviderRead => ({
          reading: usageReadError(provider, error)
        })
      )
    // Each provider fails alone: one resolver's rejection must not discard the other's reading.
    const reads = await Promise.all(wanted.map(readOne))
    const after = readSelection()
    const result: RuntimeTargetUsageRead = {}
    wanted.forEach((provider, index) => {
      const { reading, readingAccountId } = reads[index]
      // Why: the resolver's own account wins; otherwise only an unchanged selection proves whose reading it is.
      const accountId =
        readingAccountId !== undefined
          ? readingAccountId
          : before[provider] === after[provider]
              ? after[provider]
              : undefined
      if (accountId !== undefined) {
        result[provider] = { accountId, reading }
      }
    })
    return result
  }

  private async readProviderForTarget(
    provider: TargetUsageReadProvider,
    target: RateLimitRuntimeTarget,
    signal: AbortSignal,
    explicit: boolean
  ): Promise<ProviderRead> {
    // Why: off Windows there is no WSL route, and the resolvers would fall back to the host's account.
    if (target.runtime === 'wsl' && process.platform !== 'win32') {
      throw new Error('WSL is not available on this device.')
    }
    const providerSignal = this.providerUsageAbortSignal(provider)
    const isBlocked = (): boolean =>
      providerSignal.aborted || (!explicit && !this.isProviderUsageEnabled(provider))
    if (isBlocked()) {
      return { reading: null }
    }
    return this.readClaudeUsageForTarget(
      normalizeClaudeAccountSelectionTarget(target),
      signal,
      isBlocked
    )
  }

  private async readClaudeUsageForTarget(
    target: NormalizedClaudeAccountSelectionTarget,
    signal: AbortSignal,
    isBlocked: () => boolean
  ): Promise<ProviderRead> {
    // Why null: live statusline data belongs to the desktop's own fetch target, not this read's.
    if (!this.isClaudeOAuthUsageEnabled()) {
      return { reading: null }
    }
    const providerSignal = this.providerUsageAbortSignal('claude')
    const combinedSignal = AbortSignal.any([signal, providerSignal])
    const loaded = await Promise.all([
      raceDeadline(this.claudeAuthPreparationResolver?.(target), combinedSignal),
      import('../providers/claude/claude-active-usage-fetch')
    ]).catch((error: unknown) => {
      if (providerSignal.aborted) {
        return null
      }
      throw error
    })
    if (!loaded || isBlocked() || !this.isClaudeOAuthUsageEnabled()) {
      return { reading: null }
    }
    const [preparation, { fetchActiveClaudeRateLimits }] = loaded
    const reading = await fetchActiveClaudeRateLimits({
      authPreparation: preparation,
      allowPtyFallback: this.shouldAllowClaudePtyFallback(preparation),
      allowUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
      networkProxySettings: this.networkProxySettingsResolver?.(),
      signal: combinedSignal
    })
    if (isBlocked() || !this.isClaudeOAuthUsageEnabled()) {
      return { reading: null }
    }
    return { reading, readingAccountId: preparation?.readingAccount?.accountId }
  }
}
