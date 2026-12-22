import { describe, expect, it } from 'vitest'
import { readAgentSessionRefusalDetails } from '../../../../../../shared/agent-session/failures/agent-session-refusal-details'
import { agentSessionRefusalFailure } from '../../../../../../shared/agent-session/failures/agent-session-write-failure'
import { agentSessionWriteFailureText } from './agent-session-write-notice-text'

describe('agentSessionWriteFailureText pickUnavailable', () => {
  it('falls back to generic agent copy when an older host omits agent identities', () => {
    const details = readAgentSessionRefusalDetails('agent_session_operation_invalid', {
      reason: 'pickUnavailable'
    })
    const failure = agentSessionRefusalFailure({
      code: 'agent_session_operation_invalid',
      details
    })
    expect(agentSessionWriteFailureText(failure, 'composer-send')).toBe(
      "That agent isn't available on the computer running this chat, so this chat stays on its agent. Install it there or pick another agent. Your message was not sent."
    )
  })
})
