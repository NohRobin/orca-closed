import type { AgentSessionIdleConfirmation } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { acpRelayOpenWork } from '../process/acp-relay-work-markers'
import type { AcpTimelineTranslator } from '../timeline/acp-timeline-translator'
import { isAcpReadySession, type AcpStructuredChild } from './children/acp-structured-child'

/**
 * The open work a detached agent's idle stop counts. A turn the agent began itself has no end the daemon
 * reads, so its running calls count, each until its final status, as the open app keeps them
 * running past the turn's quiet end.
 */
export function acpChildRelayOpenWork(
  session: AcpStructuredChild | undefined,
  now = Date.now()
): Record<string, string[][]> | null {
  const translator = session?.lane?.translator
  if (!session || !translator) {
    return null
  }
  const wakePinned = new Set(translator.backgroundTasks.wakePinnedIds)
  const boundSynthetic = session.spec?.dialect?.wakeSettlesBackgroundTasks === true
  return acpRelayOpenWork({
    tasks: [
      ...translator.backgroundTasks.runningIds.filter(
        (id) =>
          !wakePinned.has(id) &&
          (!boundSynthetic ||
            !translator.isSyntheticBackgroundTask(id) ||
            translator.ownership.tools.backgrounded.isSyntheticIdleHoldActive(id, now))
      ),
      ...(translator.agentTurnCalls()?.ids() ?? [])
    ],
    wakeTasks: [...wakePinned],
    subagents: translator.subagents.openIds
  })
}

/** Background work kept out of live child work (unverifiable error leftovers or live child calls). */
export function acpHasHiddenBackgroundWork(
  translator: AcpTimelineTranslator | undefined,
  now = Date.now()
): boolean {
  return (
    translator?.ownership.tools.backgrounded.hasUnverified(now) === true ||
    translator?.children.hasActiveCalls() === true
  )
}

/** See `StructuredAgentSessionAdapter.confirmIdle`. */
export function acpChildConfirmIdle(
  session: AcpStructuredChild | undefined,
  now = Date.now()
): Promise<AgentSessionIdleConfirmation> | undefined {
  if (
    !session ||
    session.ended ||
    session.journalClosed !== null ||
    session.connection.exited ||
    session.connection.closed
  ) {
    return undefined
  }
  // A call that outran its turn is hidden from child work, but stopping the agent can end it.
  const translator = session.lane?.translator
  const boundSynthetic = session.spec?.dialect?.wakeSettlesBackgroundTasks === true
  if (
    translator?.backgroundTasks.runningIds.some(
      (id) =>
        translator.isSyntheticBackgroundTask(id) &&
        (!boundSynthetic ||
          translator.ownership.tools.backgrounded.isSyntheticIdleHoldActive(id, now))
    ) ||
    translator?.children.hasActiveCalls() ||
    translator?.agentTurnCalls()?.running
  ) {
    return Promise.resolve('busy')
  }
  // Unverifiable calls from a failed turn hold eviction without resetting idle activity.
  return translator?.ownership.tools.backgrounded.hasUnverified(now)
    ? Promise.resolve('unknown')
    : undefined
}

/** Settle wake-pinned tasks whose bounded hold elapsed while idle (no active turn). */
export function acpChildReconcileStaleWork(
  session: AcpStructuredChild | undefined,
  now = Date.now()
): boolean {
  const lane = session && !session.ended && session.journalClosed === null ? session.lane : null
  if (!lane || session?.turns?.running !== false || lane.openTurnId !== null) {
    return false
  }
  const expired = lane.translator.backgroundTasks.expireWakePinned(
    now,
    lane.translator.providerSessionId
  )
  if (expired.length === 0) {
    return false
  }
  lane.apply(expired)
  return true
}

/** See `StructuredAgentSessionAdapter.keptLaunchOutgrown`; only a ready chat's kept agent answers. */
export async function acpChildKeptLaunchOutgrown(
  session: AcpStructuredChild | undefined,
  toolsOutdated: boolean,
  owesWork: () => Promise<boolean>
): Promise<boolean | 'pending' | undefined> {
  const kept = isAcpReadySession(session) ? session.connection.kept : null
  // A kept agent waits for its replay only when a tools refresh could follow (one owing a fresh
  // agent, or the host's tools changed since launch) and it owes no work that would keep it.
  if (kept && (kept.freshOwed || toolsOutdated)) {
    if (await owesWork()) {
      return false
    }
    await kept.replaySettled()
  }
  return kept?.launchOutgrown
}

/** Account key a running ACP child should match: forces a replacement at idle or next send once
 *  its shared server has been retired/drained (e.g. after drift repair on the same selected account). */
export function acpChildLaunchAccountKey(
  session: AcpStructuredChild | undefined,
  launchAccount?: { target(): string | null }
): string | null {
  const target = launchAccount?.target() ?? null
  if (target === null) {
    return null
  }
  return isAcpReadySession(session) &&
    (session.connection.sharedServerLoginInvalidated || session.loginInvalidated)
    ? `${target}\0retired`
    : target
}

/** Whether a running ACP child's auth config was retired (applies even when account target is null). */
export function acpChildAuthRetired(session: AcpStructuredChild | undefined): boolean {
  return (
    isAcpReadySession(session) &&
    (session.connection.sharedServerAuthRetired === true || session.authRetired === true)
  )
}
