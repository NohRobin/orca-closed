import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { agentSuppressesOscColorQueryReplies } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isOscColorQueryReply } from '../../../../shared/terminal/protocol/queries/terminal-query-reply'

export function shouldForwardHeadlessTerminalQueryReply(
  launchAgent: TuiAgent | null | undefined,
  reply: string
): boolean {
  if (agentSuppressesOscColorQueryReplies(launchAgent)) {
    return !isOscColorQueryReply(reply)
  }
  return true
}
