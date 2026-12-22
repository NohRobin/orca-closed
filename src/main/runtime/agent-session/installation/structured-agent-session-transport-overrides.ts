import type { AcpStructuredSessionAdapterDeps } from '../../../acp/session/acp-structured-session-adapter-deps'
import type { AcpStructuredLaunchPartDeps } from '../../../acp/launch/acp-structured-launch-resolution'
import type { ClaudeStructuredSessionAdapterDeps } from '../../../claude/structured/claude-structured-session-state'
import type { StructuredAgentSessionStartupLimits } from '../../../native-chat/agent-session-wire/startup/structured-agent-session-startup-attempt-contract'

/** Provider transports are overridden only to drive the runtime against scripted children. */
export type StructuredAgentSessionTransportOverrides = {
  openAcpConnection?: AcpStructuredSessionAdapterDeps['connect']
  /** Replace command lookup/version probing for scripted ACP children; unset uses the real binary. */
  acpLaunchCommand?: Pick<AcpStructuredLaunchPartDeps, 'resolveCommand' | 'probeVersion'>
  openClaudeConnection?: ClaudeStructuredSessionAdapterDeps['openConnection']
  /** Scripted children carry fake pids the real start-time read cannot answer for. */
  readProcessStartTime?: ClaudeStructuredSessionAdapterDeps['readProcessStartTime']
  /** The shipped startup limits unless a test shortens them. */
  startupLimits?: Partial<StructuredAgentSessionStartupLimits>
}
