import { findOptionOccurrence } from '../../shared/cli/command-option-occurrence'
import { getCommandTokenPathBasename } from '../../shared/shell/command-resolution/command-token-scanner'
import { startupProgramTokenIndex } from '../../shared/agent-launch/startup/powershell-call-operator'
import { findOpenCodeRunCommand } from '../../shared/agent-status/process/opencode-headless-command'
import {
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../shared/agent-launch/startup/tui-agent-startup-shell'

const OPENCODE_EXECUTABLE = /^opencode2?(\.(exe|cmd))?$/i

/** OpenCode 2's one-port background service serves one data dir; a private server picks its own port. */
export function withOpenCodeStandaloneServer(command: string, shell: AgentStartupShell): string {
  const parsed = tokenizeStartupCommand(command, shell)
  if (!parsed.ok || findOptionOccurrence(parsed.tokens, ['--standalone', '--server'], true)) {
    return command
  }
  const { tokens, spans } = parsed
  const executable = startupProgramTokenIndex(tokens, shell)
  if (!OPENCODE_EXECUTABLE.test(getCommandTokenPathBasename(tokens[executable] ?? ''))) {
    return command
  }
  const run = findOpenCodeRunCommand(tokens, shell)
  const next = tokens[executable + 1]
  // Skip other positionals: OpenCode rejects `opencode --standalone session ...`.
  const anchor = run ? run.runIndex : next === undefined || next.startsWith('-') ? executable : -1
  const span = spans[anchor]
  if (!span || span.divergesFromShell) {
    return command
  }
  return `${command.slice(0, span.end)} --standalone${command.slice(span.end)}`
}
