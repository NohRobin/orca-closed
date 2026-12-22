import { useMemo } from 'react'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { indexAccountUsageObservations } from '../../../../../shared/agent-usage/rate-limits/account-usage-observations'
import type { ObservedAccountUsage } from '@/lib/provider-accounts/observed-account-plans'
import { useAppStoreKey } from '@/store/use-app-store-keys'

function appendObservedReading(
  inactive: readonly { accountId: string; rateLimits: ProviderRateLimits | null }[] | null,
  reading: ProviderRateLimits | null | undefined
): readonly { accountId: string; rateLimits: ProviderRateLimits | null }[] | null {
  const accountId =
    reading?.usageMetadata?.readingAccount?.accountId ??
    reading?.usageMetadata?.attemptedAccount?.accountId ??
    null
  if (!reading || !accountId) {
    return inactive
  }
  return [...(inactive ?? []), { accountId, rateLimits: reading }]
}

/** Remote rows read only their owner's streamed usage; this desktop's polls describe other logins.
 *  A provider section hidden by search reads nothing, so usage pushes rebuild no index for it. */
export function useObservedAccountUsage({
  isRemoteAccountScope,
  ownerUsage,
  localTargetUsage,
  claudeShown
}: {
  isRemoteAccountScope: boolean
  ownerUsage: RateLimitState | null
  localTargetUsage?: { claude: ProviderRateLimits | null }
  claudeShown: boolean
}): { claudeAccountUsage: ObservedAccountUsage } {
  const readsLocal = !isRemoteAccountScope
  const usage = isRemoteAccountScope ? ownerUsage : null
  const localClaude = useAppStoreKey('rateLimits', (rateLimits) =>
    readsLocal && claudeShown ? rateLimits.claude : null
  )
  const localInactiveClaude = useAppStoreKey('rateLimits', (rateLimits) =>
    readsLocal && claudeShown ? rateLimits.inactiveClaudeAccounts : null
  )
  const claude = claudeShown ? (usage?.claude ?? localClaude) : null
  const inactiveClaude = claudeShown ? (usage?.inactiveClaudeAccounts ?? localInactiveClaude) : null
  const targetClaude = readsLocal && claudeShown ? localTargetUsage?.claude : null
  const claudeAccountUsage = useMemo(
    () =>
      indexAccountUsageObservations(claude, appendObservedReading(inactiveClaude, targetClaude)),
    [claude, inactiveClaude, targetClaude]
  )
  return { claudeAccountUsage }
}
