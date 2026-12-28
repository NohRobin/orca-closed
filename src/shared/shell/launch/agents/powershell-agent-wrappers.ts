import { getPowerShellClaudeShellFunction } from './claude-shell-function'
import { getPowerShellEscapeNativeArgsFunction } from '../powershell-native-argument'

export const POWERSHELL_AGENT_WRAPPER_NAMES = ['claude'] as const
export function getPowerShellAgentWrappers(): string {
  return [getPowerShellEscapeNativeArgsFunction(), getPowerShellClaudeShellFunction()].join('\n')
}
