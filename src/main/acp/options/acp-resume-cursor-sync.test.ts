import { describe, expect, it } from 'vitest'
import { appendAgentSessionProviderHandleLink } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { buildAcpHandshakeLink } from './acp-resume-cursor-sync'

describe('buildAcpHandshakeLink linkId', () => {
  it('builds an appendable link for an opaque ACP sessionId and keeps nativeId verbatim', () => {
    const sessionId = 'acp:coder-acp:0193c8a1-2b4d-7e9f-8a12-3456789abcde'
    const { link } = buildAcpHandshakeLink({
      backend: undefined,
      kept: false,
      launch: { spec: acpLaunchSpecFor('opencode')!, resume: null },
      started: { kind: 'new', sessionId, response: { sessionId } },
      options: { concreteModelId: () => undefined },
      takeover: null,
      fence: 1,
      now: 1_000
    })
    expect(link.handle.nativeId).toBe(sessionId)
    expect(appendAgentSessionProviderHandleLink([], link)).toEqual([link])
  })
})
