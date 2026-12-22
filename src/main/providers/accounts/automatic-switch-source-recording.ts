import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../shared/agent-accounts/host-system-default-usage'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import type { OrderedAccountProvider } from '../../../shared/agent-accounts/provider-account-order'
import { switchDestinationBlock } from '../../../shared/agent-accounts/switch-destination'
import { isLegacyAgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import {
  cutCooldownResetAt,
  nextAutomaticAccountSwitchState,
  type AutomaticAccountSwitchProvider,
  type AutomaticAccountSwitchSettings
} from '../../../shared/settings/host-owned-settings'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import {
  applyManagedCooldownUpdates,
  createProviderRecoveryCheck,
  DEFAULT_ACCOUNT_COOLDOWN_MS
} from '../../../shared/settings/account-fallback-cooldowns'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import { isEligibleSwitchChain } from '../../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-chain'
export { isEligibleSwitchChain }
import type { AccountSwitchStatePatch } from './automatic-account-switch'
import type { AutomaticAccountSwitchCut } from './automatic-switch-adapter'
import type { AccountSwitchSettings } from './automatic-switch-reason'

const EMPTY_PAUSED: ReadonlySet<string> = new Set()

/** Resolves a verified cooldown key for a Claude cut independently of current selection. */
export function resolveManagedCutSourceKey(
  provider: OrderedAccountProvider,
  cut: AutomaticAccountSwitchCut,
  accounts: readonly ClaudeManagedAccount[]
): string | undefined {
  const hostAccounts = accounts.filter(
    (account) => switchDestinationBlock(account, EMPTY_PAUSED) !== 'other-runtime'
  )
  const proof = cut.sourceProof
  if (proof?.kind === 'unknown') {
    return undefined
  }
  if (proof?.kind === 'system') {
    return HOST_SYSTEM_DEFAULT_USAGE_IDS[provider]
  }
  if (proof?.kind === 'managed') {
    return hostAccounts.some((a) => a.id === proof.accountId) ? proof.accountId : undefined
  }
  if (proof?.kind === 'legacy') {
    // Only a unique, unambiguous managed home in the complete host roster proves a legacy charge.
    if (cut.record?.launchedAccount === undefined && cut.cut.launchAccount === undefined) {
      return undefined
    }
    if (!isLegacyAgentSessionAccountHome(cut.home)) {
      return undefined
    }
    const homePath = normalizeRuntimePathForComparison(cut.home.path)
    const router = getClaudeProfileRouter()
    const owners = hostAccounts.filter((a) => {
      const managedHome = router?.accountHome(a.id)
      return (
        typeof managedHome === 'string' &&
        managedHome.trim().length > 0 &&
        normalizeRuntimePathForComparison(managedHome) === homePath
      )
    })
    return owners.length === 1 ? owners[0].id : undefined
  }
  // Terminal cuts without sourceProof: require explicit verified launchedAccountId.
  return cut.launchedAccountId && hostAccounts.some((a) => a.id === cut.launchedAccountId)
    ? cut.launchedAccountId
    : undefined
}

/** Records valid source cooldowns idempotently without consuming handled IDs; returns updated settings. */
export async function recordManagedSourceCooldowns<T extends AutomaticAccountSwitchSettings>(
  provider: OrderedAccountProvider,
  cuts: readonly AutomaticAccountSwitchCut[],
  after: number,
  now: number,
  accounts: readonly ClaudeManagedAccount[],
  isCurrent: (cut: AutomaticAccountSwitchCut) => boolean,
  deps: {
    settings: () => T
    saveState: (patch: AccountSwitchStatePatch) => void
    rateLimits?: Pick<RateLimitService, 'cachedAccountUsage'> | null
    skipHome?: (homePath: string) => Promise<boolean>
    hasRecoveredAfter?: (key: string, since: number) => boolean
  }
): Promise<T> {
  const explicitUpdates: Record<string, number> = {}
  const guessedUpdates: Record<string, number> = {}
  const skippedHomes = new Map<string, boolean>()
  for (const entry of cuts) {
    if (
      entry.onward ||
      !isEligibleSwitchChain(entry.cut.chain) ||
      entry.cut.turnEndedAt <= after ||
      entry.cut.turnEndedAt > now ||
      !isCurrent(entry)
    ) {
      continue
    }
    if (deps.skipHome && isLegacyAgentSessionAccountHome(entry.home)) {
      const cached = skippedHomes.get(entry.home.path)
      const skip = cached ?? (await deps.skipHome(entry.home.path))
      skippedHomes.set(entry.home.path, skip)
      if (skip) {
        continue
      }
    }
    const key = resolveManagedCutSourceKey(provider, entry, accounts)
    if (!key) {
      continue
    }
    const until = cutCooldownResetAt(entry.cut, now)
    if (!Number.isFinite(until) || until <= now) {
      continue
    }
    const target = entry.cut.resetsAt !== undefined ? explicitUpdates : guessedUpdates
    if (until > (target[key] ?? 0)) {
      target[key] = until
    }
  }
  // Recheck synchronously after awaits so a concurrent turn completion cannot be overwritten.
  const guessedEntries = Object.entries(guessedUpdates)
  if (guessedEntries.length > 0) {
    const obs = deps.rateLimits?.cachedAccountUsage(provider, true)
    const recovered = createProviderRecoveryCheck(provider, obs, deps.hasRecoveredAfter)
    for (const [k, u] of guessedEntries) {
      if (recovered(k, u - DEFAULT_ACCOUNT_COOLDOWN_MS)) {
        delete guessedUpdates[k]
      }
    }
  }
  const patch = applyManagedCooldownUpdates(
    deps.settings(),
    provider,
    explicitUpdates,
    guessedUpdates,
    now
  )
  if (patch) {
    deps.saveState(patch)
  }
  return deps.settings()
}

/** Prunes removed saved account cooldown marks while preserving shared system keys. */
export function pruneProviderCooldownMarks(
  cooldowns: Readonly<Record<string, number>> | undefined,
  provider: AutomaticAccountSwitchProvider,
  removedIds: ReadonlySet<string>
): Record<string, number> | undefined {
  if (!cooldowns || removedIds.size === 0) {
    return undefined
  }
  const systemKey = provider === 'claude' ? HOST_SYSTEM_DEFAULT_USAGE_IDS[provider] : undefined
  let changed = false
  const next: Record<string, number> = {}
  for (const [key, until] of Object.entries(cooldowns)) {
    if (key !== systemKey && removedIds.has(key)) {
      changed = true
      continue
    }
    next[key] = until
  }
  return changed ? next : undefined
}

export function nextManagedSwitchState(
  before: AccountSwitchSettings,
  p: OrderedAccountProvider,
  cd: { sourceKey: string | undefined; resetAt: number; guessed: boolean },
  handledIds: readonly string[],
  at: number
) {
  const h = nextAutomaticAccountSwitchState(before, p, undefined, 0, handledIds, at)
  const u = cd.sourceKey !== undefined ? { [cd.sourceKey]: cd.resetAt } : {}
  const [ex, gu] = cd.guessed ? [{}, u] : [u, {}]
  return {
    automaticAccountSwitchHandledCuts: h.automaticAccountSwitchHandledCuts,
    ...applyManagedCooldownUpdates(before, p, ex, gu, at, true)!
  }
}
