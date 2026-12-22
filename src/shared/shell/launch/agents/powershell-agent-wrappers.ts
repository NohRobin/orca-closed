import { getPowerShellClaudeShellFunction } from './claude-shell-function'
import { getPowerShellEscapeNativeArgsFunction } from '../powershell-native-argument'

/** Orca's PowerShell `codex` and `claude` wrappers, after the argument escaping both call. */
export function getPowerShellAgentWrappers(): string {
  return [
    getPowerShellEscapeNativeArgsFunction(),
    getPowerShellClaudeShellFunction()
  ].join('\n')
}
