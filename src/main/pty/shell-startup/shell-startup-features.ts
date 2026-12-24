import { ORCA_CLAUDE_MODEL_URL_ENV } from '../../../shared/agent-launch/environment/claude-model-endpoint-env'
import { ORCA_OPENCODE_CONFIG_CONTENT_ENV } from '../../../shared/agent-launch/environment/agent-guard-env-restore'
import { REMOTE_VIEWER_CLIPBOARD_ENV } from '../../../shared/clipboard/remote-viewer-clipboard-env'

// Wrappers consume the feature env before user config so children cannot inherit the selection.

export const SHELL_STARTUP_FEATURE_ENV = 'ORCA_SHELL_FEATURES'

export const SHELL_STARTUP_FEATURES = [
  'overlay',
  'history',
  'markers',
  'ready',
  'identity',
  'startup',
  'claude'
] as const

export type ShellStartupFeature = (typeof SHELL_STARTUP_FEATURES)[number]

const OVERLAY_ENV_KEYS = [
  REMOTE_VIEWER_CLIPBOARD_ENV,
  'ORCA_DATA_ACCOUNT_DATA_HOME',
  'ORCA_OPENCODE_CONFIG_DIR',
  ORCA_OPENCODE_CONFIG_CONTENT_ENV,
  ORCA_CLAUDE_MODEL_URL_ENV,
  'ORCA_AGENT_TEAMS_SHIM_DIR',
  'ORCA_REMOTE_CLI_BIN_DIR'
] as const

export type ShellStartupFeatureInput = {
  shellPath: string
  /** Use the spawn environment, never process.env. */
  env: Record<string, string | undefined>
  hasStartupCommand: boolean
  /** Delivery waits for the wrapper's OSC 777 marker. */
  waitsForShellReady: boolean
  emitsStartupIdentity: boolean
}

function shellName(shellPath: string): string {
  return shellPath.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? ''
}

// Ignore inherited feature selections; derive this launch from its own intent.
export function selectShellStartupFeatures(input: ShellStartupFeatureInput): ShellStartupFeature[] {
  const shell = shellName(input.shellPath)
  const overlay = OVERLAY_ENV_KEYS.some((key) => Boolean(input.env[key]))
  const wrappedBefore = overlay || input.hasStartupCommand
  const ready = input.waitsForShellReady
  // System zshrc overwrites HISTFILE; bash needs no wrapper for history alone.
  const history = shell === 'zsh' && (Boolean(input.env.ORCA_HISTFILE) || wrappedBefore)
  // Plain Bash/Zsh panes still need the wrapper for the account-following `claude` function.
  const claudeFunction = shell === 'bash' || shell === 'zsh'

  const features: ShellStartupFeature[] = []
  if (overlay) {
    features.push('overlay')
  }
  if (history) {
    features.push('history')
  }
  // History-only panes must not gain command-marker output.
  if (wrappedBefore) {
    features.push('markers')
  }
  if (ready) {
    features.push('ready')
  }
  if (input.emitsStartupIdentity) {
    features.push('identity')
  }
  if (claudeFunction && !wrappedBefore && !history) {
    features.push('claude')
  }
  return features
}

export function encodeShellStartupFeatures(features: readonly ShellStartupFeature[]): string {
  return features.join(',')
}
