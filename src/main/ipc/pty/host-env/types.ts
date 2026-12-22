import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { NetworkProxySettings } from '../../../../shared/network/network-proxy'
import type { ClaudeRuntimeAuthPreparation } from '../../../claude-accounts/runtime-auth/runtime-auth-types'
import type { ClaudeAccountSelectionTarget } from '../../../claude-accounts/selection/runtime-selection'
import type { WslHookRelayManager } from '../../../agent-hooks/wsl-relay/wsl-hook-relay-manager'

export type BuildPtyHostEnvOptions = {
  isPackaged: boolean
  resourcesPath?: string
  userDataPath: string
  launchCommand?: string
  /** Trusted agent identity for wrapped commands that cannot be recognized from text. */
  launchAgent?: TuiAgent
  /** Selected execution shell, which may differ from inherited SHELL. */
  shellPath?: string
  isWsl?: boolean
  /** WSL relay target; null selects the default distro. Read only for WSL spawns. */
  wslDistro?: string | null
  /** Loaded WSL hook relay manager when assembling a WSL PTY environment. */
  wslHookRelay?: WslHookRelayManager | null
  agentStatusHooksEnabled: boolean
  /** CLIs found on this host's PATH; a plain shell installs only these agents' plugins. */
  agentsOnPath?: ReadonlySet<TuiAgent>
  claudeSubagentNavigationEnabled?: boolean
  /** True when Claude managed settings (`disableSideloadFlags: true`) refuse Orca plugin dirs. */
  claudeSideloadRefused?: boolean
  /** Per-agent opt-out; disabled agents must not receive managed extensions. */
  disabledTuiAgents?: Iterable<unknown> | null
  networkProxySettings?: NetworkProxySettings
  /** Headless paired runtimes hand browser launches to the client-hosted Orca browser. */
  routeBrowserOpensToClient?: boolean
  /** The daemon reapplies the Git credential guard after merging its inherited env, so askpass reflects the final pane env. */
  deferGitConfigGuardToDaemon?: boolean
}

export type PrepareClaudeAuth = (
  target?: ClaudeAccountSelectionTarget
) => Promise<ClaudeRuntimeAuthPreparation>
