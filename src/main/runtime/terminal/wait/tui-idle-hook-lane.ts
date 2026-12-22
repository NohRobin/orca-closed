import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { RuntimeTerminalWaitBlockedReason } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { hookAuthority } from '../../agent-state-rules/agent-state-rules-engine'
import { selectFreshExplicitAgentStatusRow } from '../../workspaces/process-listing/runtime-hook-agent-row-selection'
import { terminalHostConnectionMatches } from '../../orchestration/workers/transcripts/worker-provider-session'
import {
  hookLeadTurnState,
  type HookTurnState
} from '../../../../shared/agent-status/lifecycle/hook-lead-turn-state'
import { isLeadDoneUnderMonitoring } from '../../../../shared/agent-status/lifecycle/agent-lead-status-fold'

/** The main agent's hook turn plus permission-arbiter blocked verdict, with a generic prompt for hook waits lacking recognized text. */
export type TuiIdleHookTurn = {
  state: HookTurnState
  blockedReason: RuntimeTerminalWaitBlockedReason | null
  taskWakeupPending?: true
  /** Claude's lead ended its turn and only background shells it left keep it reporting work. */
  backgroundHold?: true
}

export type TuiIdleHookTurnRead = {
  agent: TuiAgent
  handles: Iterable<string>
  paneKeys: Iterable<string>
  hookRows: readonly AgentStatusIpcPayload[]
  connectionId?: string | null
  wslDistro?: string | null
  launchToken?: string | null
  titleObservedAtEpochMs?: number | null
  hasExplicitIdleTitle?: boolean
  /** When the PTY respawned: every row from before it is the previous process's. */
  respawnedAt?: number
  /** When input last reached the pane, typed or sent: a `done` from before it cannot speak for
   *  the turn that input may have started (or the agent it restarted), whose first hook can still
   *  be in flight. */
  lastInputAt?: number | null
  /** The existing permission arbiter, given the turn as the pane's explicit status. */
  resolveBlockedText(
    status: HookTurnState,
    row: AgentStatusIpcPayload
  ): RuntimeTerminalWaitBlockedReason | null
}

export type HookTurnRowRead = Pick<
  TuiIdleHookTurnRead,
  'agent' | 'handles' | 'paneKeys' | 'hookRows' | 'launchToken' | 'respawnedAt'
>

function selectCurrentHookRow(
  read: HookTurnRowRead,
  options: { ignoreStaleness?: boolean } = {}
): AgentStatusIpcPayload | null {
  const row = selectFreshExplicitAgentStatusRow(read, options)
  if (
    !row ||
    row.agentType !== read.agent ||
    row.receivedAt < (read.respawnedAt ?? -1) ||
    (read.launchToken && row.launchToken && row.launchToken !== read.launchToken)
  ) {
    return null
  }
  return row
}

/** Hook-only check (no tail-text scan) for an open permission/interactive-prompt wait on this incarnation. */
export function hasFreshHookPermissionState(read: HookTurnRowRead): boolean {
  const row = selectCurrentHookRow(read)
  return (
    row !== null &&
    hookLeadTurnState(row) === 'permission'
  )
}

/** Read the freshest pane/handle-joined hook row for this agent and process; unjoinable, stale or foreign rows leave other lanes to decide. */
export function readTuiIdleHookTurn(read: TuiIdleHookTurnRead): TuiIdleHookTurn | null {
  const row = selectCurrentHookRow(read) ?? readClaudeBackgroundHoldRow(read)
  if (!row) {
    return null
  }
  const state = hookLeadTurnState(row)
  const predatesInput = row.receivedAt < (read.lastInputAt ?? -1)
  if (state === null || (state === 'done' && predatesInput)) {
    return null
  }
  const blockedReason = read.resolveBlockedText(state, row)
  // Why the hook alone blocks: a question or custom modal paints no dialog text the arbiter knows,
  // and these hooks report its answer. Input since may have answered it before the hook arrived.
  const taskWakeupPending =
    read.agent === 'claude' &&
    row.state !== 'done' &&
    (row.claudeTaskWakeupPending === 'notification' ||
      (row.claudeTaskWakeupPending === 'finishing-turn' &&
        !(
          read.hasExplicitIdleTitle &&
          typeof read.titleObservedAtEpochMs === 'number' &&
          read.titleObservedAtEpochMs > (row.turnStartedAt ?? row.receivedAt)
        ))) &&
    row.observation?.origin === 'hook' &&
    row.providerSession?.key === 'session_id' &&
    terminalHostConnectionMatches(row.connectionId, read.connectionId ?? null, read.wslDistro) &&
    (!read.launchToken || row.launchToken === read.launchToken)
  // A replay keeps the earlier evidence time, not its arrival, so a hold seen before the last input stays behind it.
  const backgroundHold =
    read.agent === 'claude' &&
    isLeadDoneUnderMonitoring(row) &&
    (row.evidenceObservedAt ?? row.receivedAt) >= (read.lastInputAt ?? -1)
  return {
    state,
    ...(taskWakeupPending ? { taskWakeupPending: true as const } : {}),
    ...(backgroundHold ? { backgroundHold: true as const } : {}),
    blockedReason:
      blockedReason ??
      (state === 'permission' && !predatesInput ? 'agent-interactive-prompt' : null)
  }
}

/** A turn end stays true until the agent's next report, so a long watch's row outlives the freshness window. */
function readClaudeBackgroundHoldRow(read: TuiIdleHookTurnRead): AgentStatusIpcPayload | null {
  if (read.agent !== 'claude') {
    return null
  }
  const row = selectCurrentHookRow(read, { ignoreStaleness: true })
  // An aged row must still be this launch's, on this host connection.
  return row &&
    isLeadDoneUnderMonitoring(row) &&
    terminalHostConnectionMatches(row.connectionId, read.connectionId ?? null, read.wslDistro) &&
    (!read.launchToken || row.launchToken === read.launchToken)
    ? row
    : null
}

/** The tui-idle verdicts the hook lane can reach (a subset of `TuiIdleVerdict`). */
export type TuiIdleHookVerdict =
  | { kind: 'ready-strong' }
  | { kind: 'ready-weak' }
  | { kind: 'working' }
  | { kind: 'blocked'; reason: RuntimeTerminalWaitBlockedReason }
  | { kind: 'pending'; quietForeground: 'closed'; recheckAt?: number }

/** Authoritative hooks work headless without window-ready titles (#16095). Arbitrate lingering denied-dialog text against the fresh turn; absent rows leave other tiers. */
export function evaluateHookTurn(
  agent: TuiAgent | null | undefined,
  readHookTurn: () => TuiIdleHookTurn | null
): TuiIdleHookVerdict | null {
  // A ready composer can still owe a task wake-up; only that owner-produced fact vetoes Claude rest.
  if (agent === 'claude') {
    const turn = readHookTurn()
    if (!turn?.taskWakeupPending && !turn?.backgroundHold) {
      return null
    }
    if (turn.blockedReason) {
      return { kind: 'blocked', reason: turn.blockedReason }
    }
    // Why the hook decides a hold: Claude reports working until its background shells end, yet its composer is free.
    return turn.taskWakeupPending ? { kind: 'working' } : { kind: 'ready-weak' }
  }
  const authority = hookAuthority(agent)
  if (authority === 'identity-only') {
    return null
  }
  const turn = readHookTurn()
  // Why turn-end is done-only: an approval may be answered without a hook, and an unposted turn end
  // leaves any turn-end agent working forever.
  if (authority === 'turn-end' && turn?.state !== 'done') {
    return null
  }
  if (turn?.blockedReason) {
    return { kind: 'blocked', reason: turn.blockedReason }
  }
  switch (turn?.state) {
    case undefined:
      return null
    case 'done':
      return { kind: 'ready-strong' }
    case 'working':
      return { kind: 'working' }
    case 'permission':
      // Why pending: input after the wait opened may have answered it; the next hook decides.
      return { kind: 'pending', quietForeground: 'closed' }
  }
}
