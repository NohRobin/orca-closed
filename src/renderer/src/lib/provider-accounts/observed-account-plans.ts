import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  getObservedAccountUsage,
  type AccountUsageObservations
} from '../../../../shared/agent-usage/rate-limits/account-usage-observations'
import { formatPlanLabel } from '@/components/status-bar/usage/usage-roster-formatting'

type AccountSlot = { runtime: 'host' | 'wsl'; wslDistro: string | null }

export type ObservedAccountUsage = AccountUsageObservations<ProviderRateLimits>

export function getObservedAccountPlan(
  observations: ObservedAccountUsage,
  accountId: string,
  slot: AccountSlot
): string | null {
  const reading = getObservedAccountUsage(observations, { accountId, ...slot })
  return formatPlanLabel(reading?.planType, reading?.provider)
}
