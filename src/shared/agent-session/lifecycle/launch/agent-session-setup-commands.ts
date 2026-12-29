import { TUI_AGENT_DISPLAY_NAMES } from '../../../agent-launch/catalog/tui-agent-display-names'
import type { AgentSessionAccountKind } from '../../failures/agent-session-availability'
import {
  quoteStartupArg,
  type AgentStartupShell
} from '../../../agent-launch/startup/tui-agent-startup-shell'
import {
  isStockSignInProgramOnly,
  renderSignInArgv,
  resolveSignInOverrideHead
} from './agent-session-sign-in-override'

/** How a chat host signs in each agent. External internet install commands are removed in closed-network builds. */
export const AGENT_SESSION_SETUP_COMMANDS = [
  {
    agent: 'claude',
    loginCommand: ['claude', 'auth', 'login'],
    supportsOfflineInstallGuide: true
  },
  // Why device auth from another device: these browser logins redirect to the host's localhost.
  {
    agent: 'codex',
    loginCommand: ['login'],
    remoteLoginCommand: ['login', '--device-auth']
  },
  {
    agent: 'grok',
    loginCommand: ['login'],
    remoteLoginCommand: ['login', '--device-auth']
  },
  {
    agent: 'opencode',
    loginCommand: ['opencode', 'auth', 'login'],
    supportsOfflineInstallGuide: true
  },
  {
    agent: 'opencode2',
    loginCommand: ['opencode2', 'auth', 'login'],
    supportsOfflineInstallGuide: true
  },
  { agent: 'pi', loginCommand: ['pi'], slashCommand: '/login' },
  { agent: 'omp', loginCommand: ['omp'], slashCommand: '/login' },
  {
    agent: 'copilot',
    loginCommand: ['login'],
    remoteLoginCommand: ['login', '--device-code']
  },
  // `kimi login` is already a device-code login.
  {
    agent: 'kimi',
    loginCommand: ['kimi', 'login']
  },
  {
    agent: 'cursor',
    loginCommand: ['cursor-agent', 'login']
  },
  // `hermes model` picks a provider and signs in to it; Hermes has no separate login.
  {
    agent: 'hermes',
    loginCommand: ['model']
  },
  {
    agent: 'kiro',
    loginCommand: ['kiro-cli', 'login'],
    remoteLoginCommand: ['kiro-cli', 'login', '--use-device-flow']
  },
  // `goose configure` picks a provider and model and stores their keys; Goose has no separate login.
  {
    agent: 'goose',
    loginCommand: ['goose', 'configure']
  },
  // `--json` takes the pasted sign-in response instead of the browser's localhost callback.
  {
    agent: 'aug',
    loginCommand: ['auggie', 'auth', 'login', '--headless'],
    remoteLoginCommand: ['auggie', 'auth', 'login', '--headless', '--json']
  },
  {
    agent: 'kilo',
    loginCommand: ['kilo', 'auth', 'login']
  },
  {
    agent: 'mimo-code',
    loginCommand: ['mimo', 'auth', 'login']
  },
  { agent: 'gemini', loginCommand: ['gemini'], slashCommand: '/auth' },
  {
    agent: 'droid',
    loginCommand: ['droid'],
    slashCommand: '/login'
  },
  // Qwen has no login command; `/auth` in its CLI connects a provider.
  {
    agent: 'qwen-code',
    loginCommand: ['qwen'],
    slashCommand: '/auth'
  },
  // `cline auth` signs in to Cline or connects another provider.
  { agent: 'cline', loginCommand: ['cline', 'auth'] },
  {
    agent: 'devin',
    loginCommand: ['devin', 'auth', 'login'],
    remoteLoginCommand: ['devin', 'auth', 'login', '--force-manual-token-flow']
  },
  {
    agent: 'codebuddy',
    loginCommand: ['codebuddy'],
    slashCommand: '/login'
  },
  // `dsh web` opens the local Models & credentials UI; users can also set DEEPSEEK_API_KEY.
  {
    agent: 'dsh',
    loginCommand: ['dsh', 'web']
  },
  {
    agent: 'qoder-cn',
    loginCommand: ['qoderclicn'],
    slashCommand: '/login'
  },
  // An `agy` login signs in only chats on agy's own home (`system`); Orca's homes keep their own.
  {
    agent: 'antigravity',
    loginCommand: [],
    systemLoginCommand: ['agy'],
    loginEnv: { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }
  }
] as const

export function agentSessionSetupFor(agent: string | undefined) {
  return AGENT_SESSION_SETUP_COMMANDS.find(
    (entry) => entry.agent === agent || TUI_AGENT_DISPLAY_NAMES[entry.agent] === agent
  )
}

/** The terminal command that signs `agent` in on its chat host; `remote` when the user watches from another device.
 *  `commandOverride` is the agent's Command setting, parsed as chat parses it on `platform`; `shell: null` is an unknown Windows shell. */
export function agentSessionSignInCommand(
  agent: string | undefined,
  options: {
    account?: AgentSessionAccountKind
    remote: boolean
    shell?: AgentStartupShell | null
    commandOverride?: string
    platform?: NodeJS.Platform
  }
): string | null {
  const entry = agentSessionSetupFor(agent)
  // Why: host terminals follow the selected managed Claude account; other managed logins aren't known to land.
  if (!entry || (options.account === 'managed' && entry.agent !== 'claude')) {
    return null
  }
  const head = resolveSignInOverrideHead(options)
  if (entry.agent === 'claude' && options.account === 'system') {
    return options.shell === null ? null : claudeSystemSignInCommand(options.shell ?? 'posix', head)
  }
  const argv = signInStockArgv(entry, options)
  if (argv.length === 0) {
    return null
  }
  const effectiveHead = isStockSignInProgramOnly(head, argv[0], options.shell) ? null : head
  return effectiveHead
    ? renderSignInArgv([...effectiveHead, ...argv.slice(1)], options.shell, 'line')
    : renderSignInArgv(argv, options.shell)
}

/** Human-readable command label for the sign-in hint, omitting shell-dispatch wrappers. */
export function agentSessionSignInDisplayCommand(
  agent: string | undefined,
  options: {
    account?: AgentSessionAccountKind
    remote: boolean
    shell?: AgentStartupShell | null
    commandOverride?: string
    platform?: NodeJS.Platform
  }
): string | null {
  const entry = agentSessionSetupFor(agent)
  if (!entry || (options.account === 'managed' && entry.agent !== 'claude')) {
    return null
  }
  const argv = signInStockArgv(entry, options)
  if (argv.length === 0) {
    return null
  }
  const head = resolveSignInOverrideHead(options)
  const effectiveHead = isStockSignInProgramOnly(head, argv[0], options.shell) ? null : head
  return effectiveHead ? [...effectiveHead, ...argv.slice(1)].join(' ') : argv.join(' ')
}

function signInStockArgv(
  entry: (typeof AGENT_SESSION_SETUP_COMMANDS)[number],
  options: { account?: AgentSessionAccountKind; remote: boolean }
): readonly string[] {
  return options.account === 'system' && 'systemLoginCommand' in entry
    ? entry.systemLoginCommand
    : options.remote && 'remoteLoginCommand' in entry
      ? entry.remoteLoginCommand
      : entry.loginCommand
}

/** `agentSession.signInEnv`: the account home the chat's launch pins, for its sign-in terminal. */
export type AgentSessionSignInEnv = { env: Record<string, string> }

/** What the sign-in terminal adds to its environment, e.g. so a self-updating CLI doesn't update. */
export function agentSessionSignInEnv(
  agent: string | undefined
): Record<string, string> | undefined {
  const entry = agentSessionSetupFor(agent)
  return entry && 'loginEnv' in entry ? { ...entry.loginEnv } : undefined
}

/** Bypass the selected-profile function and restore the config Orca replaced for this login. */
function claudeSystemSignInCommand(
  shell: AgentStartupShell,
  head: readonly string[] | null
): string {
  const login =
    head && !isStockSignInProgramOnly(head, 'claude', shell)
      ? renderSignInArgv([...head, 'auth', 'login'], shell, 'exec')
      : null
  if (shell === 'powershell') {
    return [
      "& { $names = @('CLAUDE_CONFIG_DIR', 'ORCA_CLAUDE_INJECTED_CONFIG_DIR', 'ORCA_CLAUDE_PROFILE_POINTER'); $saved = @{};",
      "foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') };",
      'try { if ($env:ORCA_CLAUDE_INJECTED_CONFIG_DIR -and $env:CLAUDE_CONFIG_DIR -eq $env:ORCA_CLAUDE_INJECTED_CONFIG_DIR) {',
      'if ($env:ORCA_CLAUDE_USER_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR = $env:ORCA_CLAUDE_USER_CONFIG_DIR }',
      'else { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue } };',
      'Remove-Item Env:ORCA_CLAUDE_INJECTED_CONFIG_DIR, Env:ORCA_CLAUDE_PROFILE_POINTER -ErrorAction SilentlyContinue;',
      login ??
        '& (Get-Command claude -CommandType Application,ExternalScript -ErrorAction Stop | Select-Object -First 1).Source auth login',
      '} finally { foreach ($name in $names) { if ($null -eq $saved[$name]) {',
      'Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue',
      "} else { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') } } } }"
    ].join(' ')
  }
  if (shell === 'cmd') {
    // Why parentheses: cmd makes every `&` command after an `if` part of its body, and login must always run.
    return (
      '(if defined ORCA_CLAUDE_INJECTED_CONFIG_DIR if "%CLAUDE_CONFIG_DIR%"=="%ORCA_CLAUDE_INJECTED_CONFIG_DIR%" ' +
      '(if defined ORCA_CLAUDE_USER_CONFIG_DIR (set "CLAUDE_CONFIG_DIR=%ORCA_CLAUDE_USER_CONFIG_DIR%") else (set "CLAUDE_CONFIG_DIR="))) ' +
      `& set "ORCA_CLAUDE_INJECTED_CONFIG_DIR=" & set "ORCA_CLAUDE_PROFILE_POINTER=" & ${login ?? 'claude auth login'}`
    )
  }
  const script =
    'if [ -n "${ORCA_CLAUDE_INJECTED_CONFIG_DIR:-}" ] && [ "${CLAUDE_CONFIG_DIR:-}" = "$ORCA_CLAUDE_INJECTED_CONFIG_DIR" ]; then ' +
    'if [ -n "${ORCA_CLAUDE_USER_CONFIG_DIR:-}" ]; then export CLAUDE_CONFIG_DIR="$ORCA_CLAUDE_USER_CONFIG_DIR"; else unset CLAUDE_CONFIG_DIR; fi; fi; ' +
    `unset ORCA_CLAUDE_INJECTED_CONFIG_DIR ORCA_CLAUDE_PROFILE_POINTER; exec ${login ?? 'claude auth login'}`
  return `sh -c ${quoteStartupArg(script, shell)}`
}

/** Whether `agent` offers the offline company-installer and re-check flow when its CLI is missing. */
export function agentSessionSupportsInstallGuide(agent: string | undefined): boolean {
  const entry = agentSessionSetupFor(agent)
  return Boolean(
    entry && 'supportsOfflineInstallGuide' in entry && entry.supportsOfflineInstallGuide
  )
}

/** Closed-network builds never run external internet install scripts on any OS. */
export function agentSessionInstallCommand(
  _agent: string | undefined,
  _hostPlatform: string | null | undefined
): string | null {
  return null
}
