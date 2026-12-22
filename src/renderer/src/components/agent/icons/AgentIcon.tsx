import type React from 'react'
import { ClaudeIcon } from '@/components/status-bar/accounts/provider-icons'
import type { TerminalAgent } from '../../../../../shared/agent-status/identity/terminal-agent'
import { AgentLetterIcon, OpenCodeIcon } from './agent-icon-glyphs'

export function AgentIcon({
  agent,
  size = 14,
  className,
  monochrome = false
}: {
  agent: TerminalAgent | null | undefined
  size?: number
  className?: string
  monochrome?: boolean
}): React.JSX.Element {
  if (agent === 'claude' || agent === 'claude-agent-teams') {
    return <ClaudeIcon size={size} className={className} monochrome={monochrome} />
  }
  if (agent === 'opencode' || agent === 'opencode2') {
    return <OpenCodeIcon size={size} className={className} />
  }
  return <AgentLetterIcon letter="?" size={size} className={className} />
}
