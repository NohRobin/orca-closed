import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { hasUsageData } from '../../../../../shared/agent-usage/display/usage-provider-windows'

export type UsageProviderSettings = Pick<
  GlobalSettings,
  'claudeManagedAccounts' | 'opencodeSessionCookie'
> & {
  // Main reports OpenCode key presence because the renderer cannot inspect its environment or CLI store.
  opencodeGoApiKeyConfigured: boolean
}

type UsageProviderSnapshots = {
  claude: ProviderRateLimits | null | undefined
  opencodeGo: ProviderRateLimits | null | undefined
}

type UsageProviderId = ProviderRateLimits['provider']

function isProviderSnapshotPending(provider: ProviderRateLimits | null | undefined): boolean {
  return provider == null || (provider.status === 'fetching' && !hasUsageData(provider))
}

// Hide unavailable/unproven snapshots; retain configured providers through transient errors to avoid flicker.
export function isProviderConfigured(
  provider: ProviderRateLimits | null | undefined
): provider is ProviderRateLimits {
  // Older main processes may omit newer provider keys during HMR.
  if (provider == null) {
    return false
  }
  if (provider.status === 'unavailable') {
    return Boolean(provider.apiSpend)
  }
  // A refresh keeps the settled spend, which stays visible while it runs.
  if (provider.status === 'fetching' && !hasUsageData(provider) && !provider.apiSpend) {
    return false
  }
  return true
}

export function hasUsageProviderSettings(
  settings: Partial<UsageProviderSettings> | null | undefined
): boolean {
  return Boolean(
    (settings?.claudeManagedAccounts?.length ?? 0) > 0 ||
    Boolean(settings?.opencodeSessionCookie?.trim()) ||
    settings?.opencodeGoApiKeyConfigured === true
  )
}

export function hasUsageProviderSettingsForProvider(
  providerId: UsageProviderId,
  settings: Partial<UsageProviderSettings> | null | undefined
): boolean {
  if (!settings) {
    return false
  }
  if (providerId === 'claude') {
    return (settings.claudeManagedAccounts?.length ?? 0) > 0
  }
  if (providerId === 'opencode-go') {
    return (
      Boolean(settings.opencodeSessionCookie?.trim()) ||
      settings.opencodeGoApiKeyConfigured === true
    )
  }
  return false
}

export function createPendingProviderSnapshot(providerId: UsageProviderId): ProviderRateLimits {
  return {
    provider: providerId,
    session: null,
    weekly: null,
    ...(providerId === 'opencode-go' ? { monthly: null } : {}),
    updatedAt: 0,
    error: null,
    status: 'fetching'
  }
}

export function buildStatusBarUsageSettings(options: {
  rateLimits: RateLimitState
  settings: GlobalSettings | null | undefined
  remoteOwned: boolean
  isWslOwner: boolean
  detectedAgentIds: readonly TuiAgent[] | null
}): Partial<UsageProviderSettings> {
  const { rateLimits, settings, remoteOwned } = options
  // Use owner-specific durable setup flags; viewer credentials cannot establish remote configuration.
  return {
    ...(remoteOwned ? {} : settings),
    opencodeGoApiKeyConfigured: rateLimits.opencodeGoApiKeyConfigured
  }
}

export function getVisibleUsageProvider(
  providerId: UsageProviderId,
  provider: ProviderRateLimits | null | undefined,
  settings: Partial<UsageProviderSettings> | null | undefined
): ProviderRateLimits | null {
  if (isProviderConfigured(provider)) {
    return provider
  }
  if (!hasUsageProviderSettingsForProvider(providerId, settings)) {
    return null
  }
  return provider ?? createPendingProviderSnapshot(providerId)
}

export function isUsageEmptyState(
  providers: UsageProviderSnapshots,
  settings: Partial<UsageProviderSettings> | null | undefined
): boolean {
  // Wait for settings hydration before offering setup that could contradict saved accounts.
  if (!settings) {
    return false
  }
  if (
    isProviderSnapshotPending(providers.claude) ||
    isProviderSnapshotPending(providers.opencodeGo)
  ) {
    return false
  }
  return (
    !hasUsageProviderSettings(settings) &&
    !isProviderConfigured(providers.claude) &&
    !isProviderConfigured(providers.opencodeGo)
  )
}

export function isAnyUsageProviderFetching(providers: UsageProviderSnapshots): boolean {
  return [providers.claude, providers.opencodeGo].some(
    (provider) => provider?.status === 'fetching'
  )
}
