import type { ClaudeManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import type { RateLimitService } from '../../../rate-limits/service/rate-limit-service'
import type { AccountSwitchSettings } from '../../../providers/accounts/automatic-account-switch'
import type { AutomaticSwitchAdapter } from '../../../providers/accounts/automatic-switch-adapter'
import { hostSelectionId } from '../../../providers/accounts/host-account-mutation-queue'
import {
  classifyAccountUsage,
  hostCooldownAccountKey,
  isFableModel,
  latestAccountReading,
  spentUntilKnownReset,
  usageRejectsLogin
} from '../../../providers/accounts/next-account-resolution'
import { normalizeProviderAccountOrder } from '../../../../shared/agent-accounts/provider-account-order'
import { switchDestinationBlock } from '../../../../shared/agent-accounts/switch-destination'
import { readPausedAccountIds } from '../../../../shared/settings/paused-accounts'
import { cooldownHolds } from '../../../../shared/settings/account-fallback-cooldowns'
import { subscriptionSpentUntil } from '../../../../shared/agent-accounts/next-account-in-order'
import { overageCarriesTurns } from '../../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import { STALE_THRESHOLD_MS as STALE } from '../../../rate-limits/service/service-types'

export type LimitScope = 'claude' | 'fable'
export type LimitUsage = Pick<
  RateLimitService,
  'cachedAccountUsage' | 'cachedUsageRevision' | 'onStateChange' | 'onUsageChange'
>
type Reading = ReturnType<typeof latestAccountReading>
type Auth = { lastAuthenticatedAt: number; signedOutAt?: number }
type Primitive = string | number | boolean | null | undefined

export function limitScope(model?: string): LimitScope {
  return isFableModel(model) ? 'fable' : 'claude'
}

const freshThrough = (reading: NonNullable<Reading>) => reading.updatedAt + STALE + 1
const freshEnd = (reading: Reading, spent: number | null | undefined) =>
  reading && spent !== undefined ? Math.min(spent ?? Infinity, freshThrough(reading)) : 0

export function managedBackup(
  reading: Reading,
  account: Auth,
  model: 'fableWeekly' | undefined,
  cooldown: number,
  now: number
): [string, number] {
  if (
    (account.signedOutAt ?? -Infinity) >= account.lastAuthenticatedAt ||
    usageRejectsLogin(reading, account)
  ) {
    return ['signed-out', Infinity]
  }
  const usage = classifyAccountUsage(reading, account, model, now)
  if (cooldown > now || usage === 'spent') {
    const known = spentUntilKnownReset(reading, account, model, now) ?? 0
    const fresh =
      reading && freshThrough(reading) > now
        ? subscriptionSpentUntil(reading, model, now)
        : undefined
    return ['blocked', Math.max(cooldown, known, freshEnd(reading, fresh))]
  }
  return [usage, usage === 'room' && reading ? freshThrough(reading) : Infinity]
}

export function limitProjector(
  settings: Partial<AccountSwitchSettings>,
  usage: LimitUsage | null | undefined,
  now: number
) {
  const observed = new Map<'claude', ReturnType<LimitUsage['cachedAccountUsage']> | undefined>()
  return (scope: LimitScope, adapter: AutomaticSwitchAdapter) => {
    const provider = 'claude'
    const cooldowns = settings.accountCooldowns?.[provider]
    const tuple: Primitive[] = [adapter.after()]
    let next = Infinity
    const deadline = (at: number) => {
      if (at > now) {
        next = Math.min(next, at)
      }
    }
    const targetHold = (id: string | null, cooldown: number, end: number) => {
      const hold = adapter.targetHold?.(id, now)
      tuple.push(hold !== undefined)
      deadline(Math.max(cooldown, end || hold || 0))
    }
    const paused = readPausedAccountIds(settings, provider)
    const lane = provider
    const model = scope === 'fable' ? 'fableWeekly' : undefined
    if (!observed.has(lane)) {
      observed.set(lane, usage?.cachedAccountUsage(lane, true))
    }
    const readings = observed.get(lane)
    const selected = hostSelectionId(lane, settings)
    const system = latestAccountReading(readings, null)
    const cooldown = (id: string | null, r: Reading) => {
      const k = hostCooldownAccountKey(lane, id)
      return cooldownHolds(settings, lane, k, r, now) ? (cooldowns?.[k] ?? 0) : 0
    }
    const target = (id: string | null) => {
      const reading = id === null ? system : latestAccountReading(readings, id)
      const spent =
        reading && freshThrough(reading) > now && !overageCarriesTurns(reading.extraUsage)
          ? subscriptionSpentUntil(reading, undefined, now)
          : undefined
      const cd = cooldown(id, reading)
      tuple.push(cd > now)
      deadline(cd)
      targetHold(id, cd, freshEnd(reading, spent))
    }
    tuple.push(selected)
    target(selected)
    if (selected !== null) {
      target(null)
    }
    const roster: readonly ClaudeManagedAccount[] | undefined = settings.claudeManagedAccounts
    for (const account of normalizeProviderAccountOrder(
      roster ?? [],
      settings.providerAccountOrder?.[lane]
    )) {
      const block = switchDestinationBlock(account, paused)
      if (account.id === selected || block === 'other-runtime') {
        continue
      }
      tuple.push(account.id, block ?? account.lastAuthenticatedAt)
      if (!block) {
        const backup = (reading: Reading, id: string | null) => {
          const [state, end] = managedBackup(reading, account, model, cooldown(id, reading), now)
          tuple.push(state)
          deadline(end)
        }
        backup(latestAccountReading(readings, account.id), account.id)
        if (selected !== null) {
          backup(system, null)
        }
      }
    }
    return { tuple, next }
  }
}
