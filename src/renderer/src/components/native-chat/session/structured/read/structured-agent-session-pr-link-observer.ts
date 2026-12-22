import type { StructuredAgentSessionReadEffects } from './structured-agent-session-read-owner-contract'
import type { AgentSessionSubscribeEvent } from '../../../../../../../shared/agent-session/agent-session-wire'
import type { RuntimeClientTarget } from '../../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export function createStructuredAgentSessionPRLinkObserver(
  _sessionId: string,
  _target: RuntimeClientTarget
): (
  event: AgentSessionSubscribeEvent,
  getState: StructuredAgentSessionReadEffects['getState']
) => void {
  return () => {}
}
