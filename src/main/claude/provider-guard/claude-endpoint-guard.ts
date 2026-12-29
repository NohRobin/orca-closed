import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { settingsFailureText } from '../../../shared/errors/settings-parse-failure'
import { decideClaudeEndpoint, type ClaudeEnvLayer } from './claude-endpoint-policy'
import { claudeSettingsLayer, readClaudeSettingsLayers } from './claude-settings-layers'
import { readWslGuestConfig, wslGuestConfigScript } from '../../wsl/execution/wsl-guest-config-read'

type ClaudeEndpointInput = {
  env: Readonly<Record<string, string | undefined>>
  cwd: string
  /** Claude's own arguments; `--settings` outranks the user's files. */
  args?: readonly string[]
}

export function claudeSettingsArguments(args: readonly string[]): string[] {
  return args.flatMap((arg, index) =>
    arg === '--settings'
      ? (args[index + 1] ?? [])
      : arg.startsWith('--settings=')
        ? arg.slice('--settings='.length)
        : []
  )
}

/** Stops WebFetch asking api.anthropic.com about each host first, which no variable turns off. */
export const CLAUDE_NO_WEB_FETCH_PREFLIGHT = { skipWebFetchPreflight: true } as const

/** A `--settings` value that is JSON itself; null for a file's path. */
export function inlineClaudeSettings(value: string): Record<string, unknown> | null {
  if (!value.trim().startsWith('{')) {
    return null
  }
  const parsed: unknown = JSON.parse(value)
  return isRecord(parsed) ? parsed : null
}

/** The environment that keeps a local Claude Code on an internal model, or null when it must not start. */
export async function guardClaudeEndpoint(
  input: ClaudeEndpointInput & { startup?: Readonly<Record<string, string | undefined>> }
): Promise<Record<string, string> | null> {
  try {
    const files = await readClaudeSettingsLayers({
      env: { ...input.env, ...input.startup },
      cwd: input.cwd,
      settings: claudeSettingsArguments(input.args ?? [])
    })
    return await decideClaudeEndpoint([
      { source: 'launch', env: input.env },
      ...(input.startup ? [{ source: 'startup' as const, env: input.startup }] : []),
      ...files
    ])
  } catch (error) {
    console.warn(
      `[claude-endpoint-guard] Claude Code settings could not be read: ${settingsFailureText(error)}`
    )
    return null
  }
}

/** Prints the guest's environment and every settings file Claude Code merges, lowest first. */
export const WSL_CLAUDE_SETTINGS_SCRIPT = wslGuestConfigScript(`
c=\${ORCA_CLAUDE_GUARD_CONFIG_DIR:-$CLAUDE_CONFIG_DIR}
f "\${c:-$HOME}/.claude.json"
c=\${c:-$HOME/.claude}
f "$c/.config.json"; f "$c/settings.json"
f "$PWD/.claude/settings.json"
p=$PWD
while [ ! -e "$p/.git" ] && [ "$p" != / ]; do p=$(dirname "$p"); done
if [ -f "$p/.git" ]; then
  g=$(sed -n 's/^gitdir: *//p' "$p/.git")
  case $g in /*) ;; *) g=$p/$g ;; esac
  case $g in */.git/worktrees/*) m=\${g%/.git/worktrees/*}
    f "$m/.claude/settings.local.json"; f "$m\${PWD#"$p"}/.claude/settings.local.json" ;; esac
fi
f "$PWD/.claude/settings.local.json"
f /etc/claude-code/managed-settings.json
for i in /etc/claude-code/managed-settings.d/*.json; do f "$i"; done
`)

/** As `guardClaudeEndpoint`, read by the guest itself. A guest that does not answer has no address. */
export async function guardWslClaudeEndpoint(
  input: Omit<ClaudeEndpointInput, 'cwd'> & { distro: string | undefined; cwd: string | undefined }
): Promise<Record<string, string> | null> {
  const configDir = input.env.CLAUDE_CONFIG_DIR
  const guest = await readWslGuestConfig({
    distro: input.distro,
    cwd: input.cwd,
    script: WSL_CLAUDE_SETTINGS_SCRIPT,
    ...(configDir?.startsWith('/') ? { env: { ORCA_CLAUDE_GUARD_CONFIG_DIR: configDir } } : {})
  })
  const inline = claudeSettingsArguments(input.args ?? [])
  // A settings file named on the command line is the guest's, which the script did not read.
  if (inline.some((value) => !value.trim().startsWith('{'))) {
    return null
  }
  try {
    const files = guest.files.map(({ text }) => claudeSettingsLayer(text))
    const layers: ClaudeEnvLayer[] = [
      { source: 'launch', env: input.env },
      { source: 'startup', env: guest.env },
      ...files,
      ...inline.map(claudeSettingsLayer)
    ]
    return await decideClaudeEndpoint(layers, { platform: 'linux' })
  } catch (error) {
    console.warn(
      `[claude-endpoint-guard] Claude Code settings in WSL could not be read: ${settingsFailureText(error)}`
    )
    return null
  }
}
