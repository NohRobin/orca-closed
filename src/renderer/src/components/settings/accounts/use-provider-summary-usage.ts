import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { RateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'

export function useProviderSummaryUsage(
  isRemoteAccountScope: boolean,
  remoteRateLimits: RateLimitState | null
) {
  const openCodeUsage = useAppStoreKey('rateLimits', (rateLimits) => rateLimits.opencodeGo)
  const openCodeConfigured = useAppStoreKey(
    'rateLimits',
    (rateLimits) => rateLimits.opencodeGoApiKeyConfigured
  )
  return {
    credentials: {
      openCodeUsage: isRemoteAccountScope ? remoteRateLimits?.opencodeGo : openCodeUsage,
      openCodeConfigured: isRemoteAccountScope
        ? remoteRateLimits?.opencodeGoApiKeyConfigured
        : openCodeConfigured
    }
  }
}
