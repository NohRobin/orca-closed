// WebFetch asks api.anthropic.com about each host first unless a setting says not to. No variable
// turns that off, so a terminal's launch says it in `--settings`; the user's own files stay as they are.
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withArgsBeforeAgentTerminator } from '../../../shared/agent-launch/startup/agent-executable-args'
import { findClaudeExecutableIndex } from '../../../shared/agent-launch/startup/agent-resume-launch-command'
import { SETUP_AGENT_SEQUENCE_STARTUP_COMMAND_ENV } from '../../../shared/agent-launch/startup/setup-agent-sequencing'
import {
  quoteStartupArg,
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { writePluginFileAtomically } from '../../plugins/installation/plugin-atomic-file-write'
import {
  CLAUDE_NO_WEB_FETCH_PREFLIGHT,
  claudeSettingsArguments,
  inlineClaudeSettings
} from './claude-endpoint-guard'
import { MODEL_FREE_ARGUMENTS } from './claude-pty-endpoint-guard'

const NO_PREFLIGHT_JSON = JSON.stringify(CLAUDE_NO_WEB_FETCH_PREFLIGHT)

/** Windows shells can drop the quotes of inline JSON, so there Claude reads Orca's own file. */
async function noPreflightFile(): Promise<string> {
  const folder = join(getAppEnvironment().getPath('userData'), 'claude-launch-settings')
  const path = join(folder, 'no-web-fetch-preflight.json')
  if ((await readFile(path, 'utf8').catch(() => null)) !== NO_PREFLIGHT_JSON) {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writePluginFileAtomically(path, NO_PREFLIGHT_JSON, { mode: 0o600 })
  }
  return path
}

/** The launch with the setting added, or as it was: the user's own `--settings` file can't be added
 *  to without copying it, and a command Orca can't read safely isn't touched. */
export async function withoutClaudeWebFetchPreflight(
  command: string,
  shell: AgentStartupShell,
  /** Claude runs as a Windows program, not in a WSL distro. */
  onWindows: boolean
): Promise<string> {
  const parsed = tokenizeStartupCommand(command, shell)
  const at = parsed.ok ? findClaudeExecutableIndex(parsed.tokens, shell) : -1
  if (!parsed.ok || at < 0 || MODEL_FREE_ARGUMENTS.has(parsed.tokens[at + 1] ?? '')) {
    return command
  }
  try {
    // Claude reads only the last `--settings`.
    const own = claudeSettingsArguments(parsed.tokens.slice(at + 1)).at(-1)
    const inline = own === undefined ? {} : inlineClaudeSettings(own)
    if (!inline) {
      return command
    }
    const value =
      own === undefined && onWindows
        ? await noPreflightFile()
        : JSON.stringify({ ...inline, ...CLAUDE_NO_WEB_FETCH_PREFLIGHT })
    return (
      withArgsBeforeAgentTerminator(
        command,
        shell,
        findClaudeExecutableIndex,
        ` ${quoteStartupArg(`--settings=${value}`, shell)}`,
        'claude'
      ) ?? command
    )
  } catch (error) {
    console.warn('[claude-endpoint-guard] WebFetch may still ask api.anthropic.com:', error)
    return command
  }
}

/** The spawn assembly's step. A launch after a setup script keeps the agent's command in `env`. */
export async function withSpawnClaudeWebFetchPreflightOff(
  spawn: {
    args: { connectionId?: string | null }
    preAdoptedStablePane: boolean
    launchRuntime: 'host' | 'wsl' | undefined
  },
  command: string | undefined,
  env: Record<string, string>,
  shell: AgentStartupShell
): Promise<string | undefined> {
  const sequenced = env[SETUP_AGENT_SEQUENCE_STARTUP_COMMAND_ENV]
  const launched = sequenced ?? command
  if (launched === undefined || spawn.args.connectionId || spawn.preAdoptedStablePane) {
    return command
  }
  const onWindows = process.platform === 'win32' && spawn.launchRuntime !== 'wsl'
  const next = await withoutClaudeWebFetchPreflight(launched, shell, onWindows)
  if (sequenced === undefined) {
    return next
  }
  env[SETUP_AGENT_SEQUENCE_STARTUP_COMMAND_ENV] = next
  return command
}
