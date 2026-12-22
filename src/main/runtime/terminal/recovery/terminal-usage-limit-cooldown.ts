import { isTerminalAccountSpent, type TerminalUsageLimitDeps } from './terminal-usage-limit-detect'
import type { AccountCooldowns } from '../../../../shared/settings/host-owned-settings'
import {
  applyManagedCooldownUpdates,
  DEFAULT_ACCOUNT_COOLDOWN_MS
} from '../../../../shared/settings/account-fallback-cooldowns'
import { hostCooldownAccountKey } from '../../../providers/accounts/next-account-resolution'
import type {
  AutomaticSwitchAdapter,
  AutomaticSwitchTerminalAdapter,
  AutomaticSwitchTerminalLimit
} from '../../../providers/accounts/automatic-switch-adapter'
type CooldownPatch = {
  accountCooldowns?: AccountCooldowns
  accountFallbackCooldowns?: AccountCooldowns
}
export type CooldownStore<T = unknown> = {
  getSettings(): T & CooldownPatch
  updateSettings?(patch: CooldownPatch): void
}

export function offHostLimitRecorder(
  storeForHost: () => CooldownStore | undefined,
  provider: 'claude',
  hasRecoveredAfter?: (key: string, since: number) => boolean
): NonNullable<AutomaticSwitchTerminalAdapter['noteOffHostLimit']> {
  return (accountId, resetAt, now, _group, guessed = false) => {
    const store = storeForHost()
    if (!store?.updateSettings) {
      return
    }
    const settings = store.getSettings()
    const key = hostCooldownAccountKey(provider, accountId)
    if (guessed && hasRecoveredAfter?.(key, resetAt - DEFAULT_ACCOUNT_COOLDOWN_MS)) {
      return
    }
    const [ex, gu] = guessed ? [{}, { [key]: resetAt }] : [{ [key]: resetAt }, {}]
    const patch = applyManagedCooldownUpdates(settings, provider, ex, gu, now)
    if (patch) {
      store.updateSettings(patch)
    }
  }
}

export function isFreshTerminalLimit(
  adapter: AutomaticSwitchAdapter,
  ended: number,
  reset: number,
  now: number,
  predictionDenied = false
): boolean {
  const after = adapter.after()
  return (
    Number.isFinite(after) && ended > after && ended <= now && (predictionDenied || reset > now)
  )
}

export function noteFreshOffHostLimit(
  adapter: AutomaticSwitchAdapter,
  account: string | null,
  limit: AutomaticSwitchTerminalLimit,
  ended: number,
  reset: number,
  now: number
) {
  if (limit.cause === 'prediction-denied' || !isFreshTerminalLimit(adapter, ended, reset, now)) {
    return false
  }
  const g = limit.resetsAt === undefined
  adapter.terminal?.noteOffHostLimit?.(account, reset, now, limit.group, g)
  return true
}

export const canActOnTerminalLimit = (
  adapter: AutomaticSwitchAdapter,
  account: string | null,
  limit: AutomaticSwitchTerminalLimit,
  ended: number,
  reset: number,
  now: number,
  deps: Pick<TerminalUsageLimitDeps, 'readCooldowns'>
): boolean => {
  const fresh = isFreshTerminalLimit(adapter, ended, reset, now, true)
  if (!fresh || limit.cause === 'prediction-denied' || reset > now) {
    return fresh
  }
  return isTerminalAccountSpent(
    adapter,
    account,
    deps.readCooldowns(adapter.provider),
    now,
    limit.group
  )
}
