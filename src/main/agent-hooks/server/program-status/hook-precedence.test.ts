import { describe, expect, it } from 'vitest'
import {
  HOOK_SILENCE_BEFORE_PROGRAM_STATUS_FALLBACK_MS,
  programStatusHookYieldEndsAt
} from './hook-precedence'
import type { EnrichedAgentHookEventPayload } from '../server-types'
import type { AgentSubagentSnapshot } from '../../../../shared/agent-status/contracts/agent-status-subagent-snapshot'

function hookRow(
  agentType: string,
  state: 'working' | 'waiting' | 'done',
  receivedAt = 10_000,
  subagents?: AgentSubagentSnapshot[]
): EnrichedAgentHookEventPayload {
  return {
    paneKey: 'pane-1',
    connectionId: null,
    receivedAt,
    stateStartedAt: receivedAt,
    observation: {
      origin: 'hook',
      observedAt: receivedAt,
      authorityId: 'auth-1',
      incarnation: 1,
      revision: 1
    },
    payload: { agentType, state, prompt: 'run command', ...(subagents ? { subagents } : {}) }
  }
}

describe('programStatusHookYieldEndsAt', () => {
  it('keeps the silence window for claude working hooks', () => {
    expect(
      programStatusHookYieldEndsAt(hookRow('claude', 'working', 10_000), {
        agentType: 'claude',
        state: 'waiting',
        prompt: ''
      })
    ).toBe(10_000 + HOOK_SILENCE_BEFORE_PROGRAM_STATUS_FALLBACK_MS)
  })
})
