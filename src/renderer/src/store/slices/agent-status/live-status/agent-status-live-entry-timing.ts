import {
  pickHostTurnEnd,
  type AgentStatusEntry
} from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { AgentStatusPayload, AgentStatusTiming } from '../contracts/agent-status-contract'

export function resolveAgentStatusLiveEntryTiming(
  previousTurn: AgentStatusEntry | undefined,
  {
    payload,
    timing,
    updatedAt
  }: {
    payload: AgentStatusPayload
    timing?: AgentStatusTiming
    updatedAt: number
  }
) {
  const stateStartedAt =
    timing?.stateStartedAt ??
    (previousTurn && previousTurn.state === payload.state ? previousTurn.stateStartedAt : updatedAt)
  const turnStartedAt =
    timing?.turnStartedAt ??
    (previousTurn && previousTurn.state === payload.state ? previousTurn.turnStartedAt : undefined)
  const turnEnd =
    timing?.turnEndedAt !== undefined || timing?.turnEndDisposition !== undefined
      ? pickHostTurnEnd(timing)
      : previousTurn && previousTurn.state === payload.state
        ? pickHostTurnEnd(previousTurn)
        : {}
  return { stateStartedAt, turnStartedAt, turnEnd }
}
