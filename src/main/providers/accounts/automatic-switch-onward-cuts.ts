import type { OrderedAccountProvider } from '../../../shared/agent-accounts/provider-account-order'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import {
  automaticAccountSwitchAfter,
  readHandledSwitchRoot,
  type AutomaticAccountSwitchSettings
} from '../../../shared/settings/host-owned-settings'
import { isEligibleSwitchChain, nextManagedSwitchState } from './automatic-switch-source-recording'
import type { HostUsageLimitCut } from '../../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-chain'
import { usageLimitCutLaunch } from '../../native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-relaunch'
import {
  restoreAutomaticSwitchStatePatch,
  stopOnwardSwitchCuts,
  type AccountSwitchSettings,
  type AutomaticAccountSwitchSkipReason
} from './automatic-switch-reason'
import type { AccountSwitchStatePatch } from './automatic-account-switch'
import {
  switchCutMatchesSelection,
  type AutomaticAccountSwitchCut,
  type AutomaticSwitchAdapter
} from './automatic-switch-adapter'
import {
  countAutomaticSwitchOutMarkers,
  isOnwardSwitchCutEligible,
  onTimedOutSelect
} from './automatic-switch-onward'

export function buildOnwardSwitchCut(
  id: string,
  record: AgentSessionRecord,
  cut: HostUsageLimitCut & { turnEndedAt: number },
  cutId: string,
  adapter: AutomaticSwitchAdapter | undefined
): AutomaticAccountSwitchCut | undefined {
  if (!cut.signedOut || !adapter) {
    return undefined
  }
  const quota = (cut.signedOut.cause ?? 'signed-out') !== 'signed-out'
  const { launchedAccount } = record
  const { accountId: failed, home } = usageLimitCutLaunch(launchedAccount, cut.signedOut.fence)
  if (quota && failed === undefined) {
    return undefined
  }
  const onwardAccountId = adapter.onwardAccount?.(cutId, record, failed)
  const original = usageLimitCutLaunch(launchedAccount, cut.fence, cut.launchAccount).accountId
  if (!onwardAccountId || onwardAccountId === original) {
    return undefined
  }
  return {
    id,
    record,
    cut,
    home: home ?? record.accountHome,
    launchedAccountId: onwardAccountId,
    onward: {
      accountId: onwardAccountId,
      signedOutAt: cut.signedOut.at,
      ...(cut.signedOut.cause ? { cause: cut.signedOut.cause } : {}),
      ...(cut.signedOut.resetsAt !== undefined ? { resetsAt: cut.signedOut.resetsAt } : {})
    }
  }
}

export function onwardSwitchMeta(
  onward: boolean,
  handled: ReadonlySet<string>,
  cuts: readonly AutomaticAccountSwitchCut[],
  cutIdOf: (cut: AutomaticAccountSwitchCut) => string,
  fromLabel: string | undefined,
  stop?: {
    provider: 'claude'
    settings: () => AccountSwitchSettings
    saveState: (
      patch: Pick<AutomaticAccountSwitchSettings, 'automaticAccountSwitchHandledCuts'>
    ) => void
  }
) {
  const onwardHop = onward
    ? Math.max(...cuts.map((e) => countAutomaticSwitchOutMarkers(handled, cutIdOf(e)))) + 1
    : undefined
  const onwardFrom = onward ? fromLabel : undefined
  return {
    ...(onwardFrom ? { onwardFrom } : {}),
    ...(onwardHop !== undefined ? { onwardHop } : {}),
    reasonResult: (reason: AutomaticAccountSwitchSkipReason) =>
      onward && stop
        ? stopOnwardSwitchCuts(
            stop.settings(),
            stop.provider,
            cuts,
            cutIdOf,
            reason,
            onwardFrom,
            onwardHop,
            stop.saveState
          )
        : { reasons: cuts.map((cut) => ({ cut, reason })) }
  }
}

export function filterManagedSwitchCuts(
  cuts: readonly AutomaticAccountSwitchCut[],
  after: number,
  now: number,
  id: string | null,
  accountCount: number,
  handled: ReadonlySet<string>,
  cutIdOf: (cut: AutomaticAccountSwitchCut) => string,
  cutResetAt: (cut: AutomaticAccountSwitchCut['cut'], now: number) => number,
  isCurrent: (cut: AutomaticAccountSwitchCut) => boolean
): { onward: boolean; pending: AutomaticAccountSwitchCut[] } {
  const eligible = cuts.filter((c) => {
    if (
      !isEligibleSwitchChain(c.cut.chain) ||
      c.cut.turnEndedAt <= after ||
      c.cut.turnEndedAt > now ||
      !isCurrent(c)
    ) {
      return false
    }
    const cutId = cutIdOf(c)
    return c.onward
      ? c.onward.accountId === id && isOnwardSwitchCutEligible(handled, cutId, id, accountCount)
      : cutResetAt(c.cut, now) > now &&
          switchCutMatchesSelection(c, id) &&
          !readHandledSwitchRoot(handled, cutId).present
  })
  const onward = eligible.some((c) => c.onward !== undefined)
  return { onward, pending: eligible.filter((c) => Boolean(c.onward) === onward) }
}

export async function markManagedOnwardSignedOut(
  provider: 'claude',
  id: string,
  active: { lastAuthenticatedAt: number },
  affected: readonly AutomaticAccountSwitchCut[],
  after: number,
  isCurrent: () => boolean,
  deps: {
    settings: () => AccountSwitchSettings
    lane: {
      accounts: (
        s: AccountSwitchSettings
      ) => readonly { id: string; lastAuthenticatedAt: number }[] | undefined
      hostId: (s: AccountSwitchSettings) => string | null
    }
    markSignedOut?: (accountId: string, signedOutAt: number) => void | Promise<void>
    canPrepare: () => boolean
  }
): Promise<AccountSwitchSettings | null> {
  const signedOutAt = Math.max(...affected.map((e) => e.onward!.signedOutAt))
  if (active.lastAuthenticatedAt > signedOutAt) {
    return null
  }
  await deps.markSignedOut?.(id, signedOutAt)
  // Let runKeyedSerializedOperation's queued cleanup microtask release the mutation queue before checking idle.
  await Promise.resolve()
  const settings = deps.settings()
  const latestActive = (deps.lane.accounts(settings) ?? []).find((account) => account.id === id)
  return deps.lane.hostId(settings) === id &&
    latestActive !== undefined &&
    latestActive.lastAuthenticatedAt <= signedOutAt &&
    automaticAccountSwitchAfter(settings, provider) === after &&
    deps.canPrepare() &&
    isCurrent()
    ? settings
    : null
}

export type ManagedRollbackDeps = {
  settings: () => AccountSwitchSettings
  saveState: (patch: AccountSwitchStatePatch) => void
  now: () => number
}

export function createManagedRollbackRecorder(
  provider: OrderedAccountProvider,
  resolveCooldown: () => { sourceKey: string | undefined; resetAt: number; guessed: boolean },
  handledIds: readonly string[],
  onward: boolean,
  deps: ManagedRollbackDeps,
  current: () => boolean,
  superseded: Error
) {
  let undo: (() => void) | undefined
  return {
    beforeCommit: (stillIdle) => {
      const at = deps.now()
      const cd = resolveCooldown()
      if (!stillIdle() || !current() || (!onward && cd.resetAt <= at)) {
        throw superseded
      }
      const before = deps.settings()
      const rec = nextManagedSwitchState(before, provider, cd, handledIds, at)
      deps.saveState(rec)
      undo = () => {
        const patch = restoreAutomaticSwitchStatePatch(deps.settings(), before, rec, provider)
        if (patch) {
          deps.saveState(patch)
        }
      }
    },
    rollback: () => undo?.(),
    watchTimeout: (selectP, expectedId, sameHost) =>
      onTimedOutSelect(selectP, expectedId, (ok) => {
        if (!ok && sameHost()) {
          undo?.()
        }
      })
  }
}
