import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { providerDisabledUsageSnapshot } from './disabled-usage-snapshot'
import type {
  ActiveRateLimitProvider,
  GatedUsageProvider,
  InternalRateLimitState,
  OpenCodeGoResolvedConfig,
  ProviderUsagePolicy,
  ProviderUsagePolicyContext,
  ProviderUsagePolicyResolver
} from './service-types'

export const GATED_PROVIDER_STATE_SLOTS: readonly (readonly [
  GatedUsageProvider,
  keyof InternalRateLimitState
])[] = [
  ['claude', 'claude'],
  ['opencode-go', 'opencodeGo']
]

export function hasOpenCodeGoConfiguredCredential(config: OpenCodeGoResolvedConfig): boolean {
  return (
    Boolean(config.sessionCookie.trim()) ||
    Boolean(config.apiKey.trim()) ||
    config.apiKeyError !== null ||
    config.apiKeyReadSkipped
  )
}

/** Tracks per-provider usage policies, abort signals, and configured-only probe skips. */
export class ProviderUsageGate {
  private providerUsagePolicyResolver: ProviderUsagePolicyResolver | null = null
  private readonly abortControllers = new Map<GatedUsageProvider, AbortController>()
  // Avoid repeating credential probes on every focus once a configured-only provider has no saved key.
  private readonly configuredOnlySkipped = new Set<'opencode-go'>()
  // Keep settled readings across hide/disconnect so quick paired reconnects honor MIN_REFETCH_MS.
  private readonly suspendedReadings = new Map<GatedUsageProvider, ProviderRateLimits>()
  private readonly lastPolicies = new Map<GatedUsageProvider, ProviderUsagePolicy>()

  recordPolicyTransition(
    provider: GatedUsageProvider,
    next: ProviderUsagePolicy
  ): ProviderUsagePolicy | undefined {
    const previous = this.lastPolicies.get(provider)
    this.lastPolicies.set(provider, next)
    return previous
  }

  setProviderUsagePolicyResolver(resolver: ProviderUsagePolicyResolver): void {
    this.providerUsagePolicyResolver = resolver
  }

  getPolicy(
    provider: GatedUsageProvider,
    hasPairedViewer: boolean,
    nativeChatPreview?: ProviderUsagePolicyContext['nativeChatPreview']
  ): ProviderUsagePolicy {
    return (
      this.providerUsagePolicyResolver?.(provider, { hasPairedViewer, nativeChatPreview }) ??
      'enabled'
    )
  }

  isEnabled(provider: GatedUsageProvider, hasPairedViewer: boolean): boolean {
    return this.getPolicy(provider, hasPairedViewer) !== 'disabled'
  }

  isActiveForPolling(provider: ActiveRateLimitProvider, hasPairedViewer: boolean): boolean {
    const policy = this.getPolicy(provider, hasPairedViewer)
    if (policy === 'disabled') {
      return false
    }
    if (
      policy === 'configured-only' &&
      provider === 'opencode-go' &&
      this.configuredOnlySkipped.has(provider)
    ) {
      return false
    }
    return true
  }

  /** Skipped now for a missing credential, as opposed to turned off. */
  isMissingCredentialSkip(provider: 'opencode-go', hasPairedViewer: boolean): boolean {
    return (
      this.configuredOnlySkipped.has(provider) &&
      this.getPolicy(provider, hasPairedViewer) === 'configured-only'
    )
  }

  isConfiguredOnlySkipped(provider: 'opencode-go'): boolean {
    return this.configuredOnlySkipped.has(provider)
  }

  clearConfiguredOnlySkipped(provider: 'opencode-go'): void {
    this.configuredOnlySkipped.delete(provider)
  }

  suspendReading(provider: GatedUsageProvider, reading: ProviderRateLimits | null): void {
    if (reading && reading.updatedAt > 0 && reading.status !== 'fetching') {
      this.suspendedReadings.set(provider, reading)
    }
  }

  peekSuspendedReading(provider: GatedUsageProvider): ProviderRateLimits | null {
    return this.suspendedReadings.get(provider) ?? null
  }

  takeSuspendedReading(provider: GatedUsageProvider): ProviderRateLimits | null {
    const saved = this.suspendedReadings.get(provider) ?? null
    this.suspendedReadings.delete(provider)
    return saved
  }

  clearSuspendedReading(provider: GatedUsageProvider): void {
    this.suspendedReadings.delete(provider)
  }

  isConfiguredOnlyPreSkipped(
    provider: 'opencode-go',
    policy: ProviderUsagePolicy,
    force?: boolean
  ): boolean {
    return (
      policy === 'disabled' ||
      (!force && policy === 'configured-only' && this.configuredOnlySkipped.has(provider))
    )
  }

  settleConfiguredOnlySkip(
    provider: 'opencode-go',
    hasPairedViewer: boolean,
    hasCredential: boolean
  ): boolean {
    if (this.getPolicy(provider, hasPairedViewer) === 'configured-only' && !hasCredential) {
      this.configuredOnlySkipped.add(provider)
      return true
    }
    this.configuredOnlySkipped.delete(provider)
    return false
  }

  signal(provider: GatedUsageProvider): AbortSignal {
    let controller = this.abortControllers.get(provider)
    if (!controller) {
      controller = new AbortController()
      this.abortControllers.set(provider, controller)
    }
    return controller.signal
  }

  captureAllSignals(): Record<GatedUsageProvider, AbortSignal> {
    return {
      claude: this.signal('claude'),
      'opencode-go': this.signal('opencode-go')
    }
  }

  fetchSignal(provider: GatedUsageProvider, cycleSignal: AbortSignal): AbortSignal {
    return AbortSignal.any([cycleSignal, this.signal(provider)])
  }

  abort(provider: GatedUsageProvider): void {
    const controller = this.abortControllers.get(provider)
    if (controller) {
      controller.abort()
    }
    this.abortControllers.set(provider, new AbortController())
  }

  reconcileState(
    state: InternalRateLimitState,
    hasPairedViewer: boolean,
    onDisabled: (provider: GatedUsageProvider) => void
  ): {
    nextState: InternalRateLimitState
    stateChanged: boolean
    reEnabled: boolean
    sharedReEnabled: boolean
    configuredOnlyChanged: boolean
  } {
    const nextState: InternalRateLimitState = { ...state }
    let stateChanged = false
    let sharedReEnabled = false
    let configuredOnlyChanged = false

    const markReEnabled = (): void => {
      sharedReEnabled = true
    }

    for (const [provider, slot] of GATED_PROVIDER_STATE_SLOTS) {
      const policy = this.getPolicy(provider, hasPairedViewer)
      const previousPolicy = this.recordPolicyTransition(provider, policy)
      const disabledSnapshot = providerDisabledUsageSnapshot(provider)
      if (policy === 'disabled') {
        if (previousPolicy !== 'disabled') {
          this.suspendReading(provider, state[slot])
          this.abort(provider)
          onDisabled(provider)
          if (state[slot] !== disabledSnapshot) {
            nextState[slot] = disabledSnapshot
            stateChanged = true
          }
        }
        continue
      }
      if (policy === 'configured-only' && previousPolicy === 'enabled') {
        this.abort(provider)
        configuredOnlyChanged = true
        if (state[slot]?.status === 'fetching') {
          nextState[slot] = disabledSnapshot
          stateChanged = true
        }
      }
      if (policy === 'enabled' && provider === 'opencode-go') {
        this.clearConfiguredOnlySkipped(provider)
        if (previousPolicy === 'configured-only') {
          markReEnabled()
        }
      }
      if (
        policy === 'configured-only' &&
        provider === 'opencode-go' &&
        this.isConfiguredOnlySkipped(provider) &&
        !(state[slot] === disabledSnapshot && this.peekSuspendedReading(provider))
      ) {
        continue
      }
      if (state[slot] === disabledSnapshot) {
        nextState[slot] = this.takeSuspendedReading(provider)
        stateChanged = true
        markReEnabled()
      }
    }

    return {
      nextState,
      stateChanged,
      reEnabled: sharedReEnabled,
      sharedReEnabled,
      configuredOnlyChanged
    }
  }
}
