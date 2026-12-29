import { homedir } from 'node:os'
import { parseWslUncPath, toLinuxPath } from '../../../shared/file-access/wsl-paths'
import {
  CLAUDE_BLOCKED_MODEL_URL,
  CLAUDE_INTERNAL_MODEL_REFUSAL,
  ORCA_CLAUDE_MODEL_URL_ENV
} from '../../../shared/agent-launch/environment/claude-model-endpoint-env'
import {
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../../shared/agent-launch/startup/tui-agent-startup-shell'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import {
  getAgentLaunchExecutableName,
  recognizeAgentLaunchCommand
} from '../../../shared/agent-launch/startup/agent-command-line-intent'
import { resolveSetupAgentSequenceLaunchCommand } from '../../../shared/agent-launch/startup/setup-agent-sequencing'
import { applyClaudeOutboundGuardEnv } from '../../../shared/agent-launch/environment/agent-outbound-guard-env'
import { loadSessionShellStartupEnvVars } from '../../pty/shell-startup/shell-startup-env'
import { hostShellEnvironment } from '../../runtime/agent-session/environment/structured-agent-shell-environment'
import { OrchestrationError } from '../../runtime/orchestration/orchestration-error'
import {
  CLAUDE_ENDPOINT_ENV_KEYS,
  claudeStandInToken,
  decideClaudeEndpoint,
  type ClaudeEnvLayer
} from './claude-endpoint-policy'
import { readClaudeSettingsLayers } from './claude-settings-layers'
import { guardClaudeEndpoint, guardWslClaudeEndpoint } from './claude-endpoint-guard'

// These answer without a model, so they must work before any address is configured.
export const MODEL_FREE_ARGUMENTS = new Set(['--help', '-h', '--version', '-v', 'mcp', 'plugin'])

type StartupEnv = Partial<Record<string, string>>

/** What the user's shell profile sets on top of the environment Orca hands the terminal. */
async function profileEnv(env: Readonly<Record<string, string>>): Promise<StartupEnv> {
  const statically = await loadSessionShellStartupEnvVars(CLAUDE_ENDPOINT_ENV_KEYS, env)
  if (env.HOME && env.HOME !== process.env.HOME) {
    return statically
  }
  // Running the profile also sees addresses it sources or computes.
  const captured = await hostShellEnvironment().catch((): NodeJS.ProcessEnv => ({}))
  return {
    ...statically,
    ...Object.fromEntries(
      CLAUDE_ENDPOINT_ENV_KEYS.flatMap((key) =>
        captured[key] !== undefined && captured[key] !== process.env[key]
          ? [[key, captured[key]]]
          : []
      )
    )
  }
}

function commandTokens(command: string, shell: AgentStartupShell): readonly string[] {
  const parsed = tokenizeStartupCommand(command, shell)
  return parsed.ok ? parsed.tokens : []
}

/** Claude's arguments and the variables assigned to it, wherever the command line starts it. */
function readClaudeCommand(
  command: string,
  shell: AgentStartupShell
): { args: string[]; assigned: Record<string, string> } | null {
  const tokens = commandTokens(command, shell)
  let assigned: Record<string, string> = {}
  let startsProgram = true
  for (const [index, token] of tokens.entries()) {
    if (/^(?:&&?|\|\|?|;)$/.test(token)) {
      startsProgram = true
      assigned = {}
      continue
    }
    if (!startsProgram) {
      continue
    }
    const [, name, value] = /^(\w+)=(.*)$/s.exec(token) ?? []
    if (name) {
      assigned[name] = value ?? ''
    } else if (getAgentLaunchExecutableName(token) === 'claude') {
      return { args: tokens.slice(index + 1), assigned }
    } else {
      startsProgram = /^(?:env|exec|command|nohup)$/.test(token)
    }
  }
  return null
}

function writeEnv(
  target: { env: Record<string, string>; envToDelete: string[] },
  values: Readonly<Record<string, string>>
): void {
  for (const [key, value] of Object.entries(values)) {
    target.env[key] = value
    const deletion = target.envToDelete.indexOf(key)
    if (deletion !== -1) {
      target.envToDelete.splice(deletion, 1)
    }
  }
}

/** A plain local shell cannot be refused, so a `claude` typed there gets a dead address unless the
 *  user configured an internal one. */
async function guardPlainShell(
  target: { env: Record<string, string>; envToDelete: string[]; cwd?: string },
  inherited: Readonly<Record<string, string | undefined>>
): Promise<void> {
  applyClaudeOutboundGuardEnv(target.env, { inheritedEnv: inherited })
  const startup = await loadSessionShellStartupEnvVars(CLAUDE_ENDPOINT_ENV_KEYS, target.env)
  const shell: ClaudeEnvLayer[] = [
    { source: 'launch', env: inherited },
    { source: 'launch', env: startup }
  ]
  const files = await readClaudeSettingsLayers({
    env: { ...inherited, ...startup },
    cwd: target.cwd ?? homedir()
  }).catch(() => [])
  writeEnv(target, claudeStandInToken([...shell, ...files]))
  if (!(await decideClaudeEndpoint(shell))) {
    writeEnv(target, {
      ANTHROPIC_BASE_URL: CLAUDE_BLOCKED_MODEL_URL,
      // Only a profile seen to name an external address is overruled; it may set an internal one unseen.
      ...(startup.ANTHROPIC_BASE_URL
        ? { [ORCA_CLAUDE_MODEL_URL_ENV]: CLAUDE_BLOCKED_MODEL_URL }
        : {})
    })
  }
}

/** Keeps a new terminal's Claude Code on an internal model. Throws when Orca itself is about to
 *  start Claude Code and its address is missing or external. */
export async function applyClaudeEndpointGuard(options: {
  env: Record<string, string>
  envToDelete: string[]
  command: string | undefined
  agent?: TuiAgent
  shell: AgentStartupShell
  cwd?: string
  connectionId?: string
  wsl?: { distro?: string }
}): Promise<void> {
  const command = resolveSetupAgentSequenceLaunchCommand(options.env, options.command)
  const claude = command === undefined ? null : readClaudeCommand(command, options.shell)
  const startsClaude =
    command !== undefined &&
    (claude !== null ||
      options.agent === 'claude' ||
      recognizeAgentLaunchCommand(command)?.agent === 'claude')
  const inherited: Record<string, string | undefined> = { ...process.env }
  for (const key of options.envToDelete) {
    delete inherited[key]
  }
  Object.assign(inherited, options.env)
  if (!startsClaude) {
    if (!options.connectionId && !options.wsl) {
      await guardPlainShell(options, inherited)
    }
    return
  }
  const { args, assigned } = claude ?? {
    args: [...commandTokens(command, options.shell)],
    assigned: {}
  }
  const modelFree = args[0] !== undefined && MODEL_FREE_ARGUMENTS.has(args[0])
  const guarded = options.connectionId
    ? null
    : options.wsl
      ? await guardWsl(options, options.wsl, args, assigned)
      : await guardClaudeEndpoint({
          env: inherited,
          startup: { ...(await profileEnv(options.env)), ...assigned },
          cwd: options.cwd ?? homedir(),
          args
        })
  if (guarded) {
    writeEnv(options, { ...guarded, [ORCA_CLAUDE_MODEL_URL_ENV]: guarded.ANTHROPIC_BASE_URL! })
    return
  }
  if (!modelFree) {
    throw new OrchestrationError('capability_unsupported', CLAUDE_INTERNAL_MODEL_REFUSAL)
  }
  writeEnv(options, {
    ANTHROPIC_BASE_URL: CLAUDE_BLOCKED_MODEL_URL,
    [ORCA_CLAUDE_MODEL_URL_ENV]: CLAUDE_BLOCKED_MODEL_URL
  })
}

function guardWsl(
  options: { env: Record<string, string>; cwd?: string },
  wsl: { distro?: string },
  args: readonly string[],
  assigned: Readonly<Record<string, string>>
): Promise<Record<string, string> | null> {
  const unc = options.cwd ? parseWslUncPath(options.cwd) : null
  return guardWslClaudeEndpoint({
    distro: unc?.distro ?? wsl.distro,
    cwd: options.cwd ? (unc?.linuxPath ?? toLinuxPath(options.cwd)) : undefined,
    // Only what Orca adds crosses into the guest; its own Windows environment does not.
    env: { ...options.env, ...assigned },
    args
  })
}
