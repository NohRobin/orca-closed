import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import { selectFreshExplicitAgentStatus } from '../../workspaces/process-listing/runtime-hook-agent-row-selection'

/** The main agent's turn start from its fresh hook row: null with no row about this turn, false when
 *  a row since the turn began says it is not working. */
export function selectTurnStopHookStart(args: {
  handle: string
  paneKey: string
  turnStartedAt: number | null
  rawRows: readonly AgentStatusIpcPayload[]
}): number | null | false {
  const { handle, paneKey, turnStartedAt, rawRows } = args
  if (turnStartedAt === null) {
    return false
  }
  const hook = selectFreshExplicitAgentStatus({
    handles: [handle],
    paneKeys: [paneKey],
    hookRows: rawRows
  })
  if (hook?.status === 'working' && hook.mainAgentWorkingStartedAt !== null) {
    return hook.mainAgentWorkingStartedAt
  }
  return !hook || hook.updatedAt < turnStartedAt ? null : false
}
