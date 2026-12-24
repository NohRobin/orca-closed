import { homedir } from 'node:os'
import { parseWslUncPath, toLinuxPath } from '../../../shared/file-access/wsl-paths'
import { ORCA_OPENCODE_CONFIG_CONTENT_ENV } from '../../../shared/agent-launch/environment/opencode-config-content-env'
import { OPENCODE_INTERNAL_MODEL_REFUSAL } from '../../../shared/agent-launch/choices/opencode-model-refusals'
import {
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { startupProgramTokenIndex } from '../../../shared/agent-launch/startup/powershell-call-operator'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import { loadSessionShellStartupEnvVars } from '../../pty/shell-startup/shell-startup-env'
import { OrchestrationError } from '../../runtime/orchestration/orchestration-error'
import { getOpenCodeLaunchExecutable } from '../model-launch/opencode-launch-capabilities'
import { guardOpenCodeProviders, parseOpenCodeConfigText } from './opencode-provider-guard'
import { guardWslOpenCodeProviders } from './opencode-wsl-provider-guard'

const USER_CONFIG_ENV_KEYS = [
  'XDG_CONFIG_HOME',
  'OPENCODE_CONFIG',
  'OPENCODE_CONFIG_DIR',
  'OPENCODE_CONFIG_CONTENT'
] as const

// These manage OpenCode itself, so they must work before any model is configured.
const MODEL_FREE_SUBCOMMANDS = new Set([
  'auth',
  'debug',
  'mcp',
  'models',
  'plugin',
  'service',
  'stats',
  'uninstall',
  'update',
  'upgrade',
  '--help',
  '-h',
  '--version',
  '-v'
])

/** An SSH host's files are not readable here, so only OpenCode's own hosted providers are closed. */
const HOSTED_PROVIDERS = [
  'opencode',
  'opencode-go',
  'amazon-bedrock',
  'anthropic',
  'azure',
  'cerebras',
  'cohere',
  'deepseek',
  'github-copilot',
  'gitlab',
  'google',
  'google-vertex',
  'google-vertex-anthropic',
  'groq',
  'huggingface',
  'mistral',
  'nvidia',
  'openai',
  'openrouter',
  'perplexity',
  'togetherai',
  'vercel',
  'xai'
]

function startsModelSession(command: string, shell: AgentStartupShell): boolean {
  const parsed = tokenizeStartupCommand(command, shell)
  if (!parsed.ok) {
    return true
  }
  const next = parsed.tokens[startupProgramTokenIndex(parsed.tokens, shell) + 1]
  return next === undefined || !MODEL_FREE_SUBCOMMANDS.has(next)
}

async function effectiveEnv(
  env: Readonly<Record<string, string>>
): Promise<Record<string, string | undefined>> {
  const startup = await loadSessionShellStartupEnvVars(USER_CONFIG_ENV_KEYS, env)
  return { ...startup, ...process.env, ...env }
}

/** Closes external OpenCode providers for a new terminal, typed commands included. Throws when Orca
 *  itself is about to start OpenCode and no internal provider is left to run it. */
export async function applyOpenCodeProviderGuard(options: {
  env: Record<string, string>
  envToDelete: string[]
  command: string | undefined
  agent?: TuiAgent
  shell: AgentStartupShell
  cwd?: string
  connectionId?: string
  wsl?: { distro?: string }
}): Promise<void> {
  const { env, command } = options
  const startsOpenCode =
    command !== undefined && getOpenCodeLaunchExecutable(command, options.agent) !== null
  if (options.connectionId) {
    if (startsOpenCode) {
      const inline = parseOpenCodeConfigText(env.OPENCODE_CONFIG_CONTENT?.trim() || '{}') ?? {}
      const disabled = Array.isArray(inline.disabled_providers) ? inline.disabled_providers : []
      env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
        ...inline,
        disabled_providers: [...new Set([...disabled, ...HOSTED_PROVIDERS])]
      })
    }
    return
  }
  // A plain WSL shell would have to start the distro's login shell twice; Orca's launches do.
  if (options.wsl && !startsOpenCode) {
    return
  }
  const wslPath = options.cwd ? parseWslUncPath(options.cwd) : null
  const guard = options.wsl
    ? await guardWslOpenCodeProviders({
        distro: wslPath?.distro ?? options.wsl.distro,
        cwd: options.cwd ? (wslPath?.linuxPath ?? toLinuxPath(options.cwd)) : undefined,
        env
      })
    : await guardOpenCodeProviders({
        env: await effectiveEnv(env),
        directory: options.cwd ?? homedir()
      })
  if (startsOpenCode && guard.allowed.length === 0 && startsModelSession(command, options.shell)) {
    throw new OrchestrationError('capability_unsupported', OPENCODE_INTERNAL_MODEL_REFUSAL)
  }
  for (const [key, value] of Object.entries(guard.env)) {
    env[key] = value
    const deletion = options.envToDelete.indexOf(key)
    if (deletion !== -1) {
      options.envToDelete.splice(deletion, 1)
    }
  }
  if (startsOpenCode) {
    env[ORCA_OPENCODE_CONFIG_CONTENT_ENV] = guard.env.OPENCODE_CONFIG_CONTENT
  }
}
