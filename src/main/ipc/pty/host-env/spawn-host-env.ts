import { readPersistedWindowsPathSegmentsAsync } from '../../../pty/environment/windows-environment-path'
import { getClaudeAgentViewService } from '../../../claude/agent-view/agent-view-service'
import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { stampRuntimeSourceEnv } from '../../../../shared/remote-runtime/host-catalog/runtime-source-env'
import { SETUP_AGENT_SEQUENCE_SETUP_SCRIPT_ENV } from '../../../../shared/agent-launch/startup/setup-agent-sequencing'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { readEnvironmentVariable } from '../../../../shared/shell/launch/environment-overlay'
import { isClaudeSideloadingRefused } from '../../../claude/configuration/claude-sideload-policy'
import { addWslEnvKeys } from '../../../../shared/shell/wsl/wsl-env'
import { isAgentStatusHooksEnabled } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import {
  awaitWslAgentPluginGuestReadiness,
  loadWslHookRelayManager
} from '../../../agent-hooks/wsl-relay/lazy-wsl-hook-relay'
import { isSafePtySessionId } from '../../../daemon/sessions/pty-session-id'
import type { IPtyProvider } from '../../../providers/pty/provider-contract'
import { stampWslOrchestrationCompatibilityHost } from '../../../pty/shell-startup/wsl-orca-env'
import { getRuntimeSourceStamp } from '../../../runtime/hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeService } from '../../../runtime/orca-runtime'
import { buildPtyHostEnv } from './assembly'
import { detectBareShellPluginAgentsOnPath } from '../../../agent-hooks/installation/bare-shell-plugin-agent-presence'
import { runAsWslLaunchUserAct } from '../../../wsl/discovery/wsl-background-exec-gate'
import { promoteAgentTeamsShimPath } from './path'
import { isWslTerminalSpawn, type PtyLaunchTarget } from './wsl-terminal-spawn'
import { clearProviderPtyState } from '../provider/state-cleanup'

export type PtySpawnHostEnv = {
  launchCommand: string | undefined
  /** Environment before host injection; window commits report this snapshot. */
  baseEnv: Record<string, string> | undefined
  env: Record<string, string> | undefined
}

type PtySpawnHostEnvArgs = {
  launchAgent: TuiAgent | undefined
  command: string | undefined
  /** The lane's spawn env before Orca's host env. */
  env: Record<string, string> | undefined
  cwd: string | undefined
  shellOverride: string | undefined
  expectedWslDistro: string | null
  launchTarget: PtyLaunchTarget
  /** An adopted stable pane launches nothing, so it gets no launch prep. */
  preAdopted: boolean
  isDaemonHostSpawn: boolean
  sessionId: string | undefined
  /** A failed env build sweeps per-PTY state only for an id this request minted. */
  mintedSessionId: boolean
  /** Host accepts empty IDs without host env; window rejects them. */
  emptySessionIdSkipsHostEnv: boolean
  /** A restore no user act asked for (#35813): its prep must not start a stopped WSL distro. */
  wslPassiveRestore?: boolean
  requestedAgentTeamsPath: string | undefined
  provider: IPtyProvider
  deps: {
    runtime?: OrcaRuntimeService
    getSettings?: () => GlobalSettings | undefined
  }
}

/**
 * Every spawn but a passive restore is a launch someone asked for, so its prep may start the WSL
 * distro it runs in. A passive restore's prep goes through the E9 gates and skips on a stopped one.
 */
export async function resolvePtySpawnHostEnv(args: PtySpawnHostEnvArgs): Promise<PtySpawnHostEnv> {
  const target = args.launchTarget
  return runAsWslLaunchUserAct(
    {
      isWsl: target.runtime === 'wsl',
      passiveRestore: args.wslPassiveRestore === true,
      distro: args.expectedWslDistro || target.wslDistro?.trim() || null
    },
    () => resolvePtySpawnHostEnvForAct(args)
  )
}

async function resolvePtySpawnHostEnvForAct(args: PtySpawnHostEnvArgs): Promise<PtySpawnHostEnv> {
  const { deps, launchTarget: target } = args
  const launchCommand = args.preAdopted ? undefined : args.command
  const baseEnv = args.env
  const isWsl = isWslTerminalSpawn(args.shellOverride, args.cwd)
  const ptySettings = args.isDaemonHostSpawn ? deps.getSettings?.() : undefined
  const hostEnv: PtySpawnHostEnv = { launchCommand, baseEnv, env: baseEnv }
  const sessionId = args.sessionId
  if (
    !args.isDaemonHostSpawn ||
    args.preAdopted ||
    (args.emptySessionIdSkipsHostEnv && !sessionId)
  ) {
    return hostEnv
  }
  if (sessionId === undefined) {
    // Daemon spawns require an ID before environment preparation.
    throw new Error('Invariant violation: daemon spawn without sessionId')
  }
  // Session IDs reach filesystem paths; reject traversal before any writes.
  if (!isSafePtySessionId(sessionId, getAppEnvironment().getPath('userData'))) {
    throw new Error('Invalid PTY session id')
  }
  const wslDistro = target.runtime === 'wsl' ? args.expectedWslDistro : null
  // Preserve caller environment for reused renderer/split requests.
  const env = { ...baseEnv }
  try {
    await awaitWslAgentPluginGuestReadiness({
      settings: ptySettings,
      isWsl,
      distro: wslDistro,
      launchAgent: isTuiAgent(args.launchAgent) ? args.launchAgent : undefined,
      launchCommand
    })
    await getClaudeAgentViewService().readyForLaunch({
      settings: ptySettings,
      isWsl,
      launchAgent: args.launchAgent,
      launchCommand
    })
    const agentStatusHooksEnabled = isAgentStatusHooksEnabled(ptySettings)
    const claudeEnabled = isTuiAgentEnabled('claude', ptySettings?.disabledTuiAgents)
    const [agentsOnPath, wslHookRelay, claudeSideloadRefused] = await Promise.all([
      agentStatusHooksEnabled
        ? detectBareShellPluginAgentsOnPath(ptySettings)
        : Promise.resolve(undefined),
      isWsl && agentStatusHooksEnabled ? loadWslHookRelayManager() : Promise.resolve(null),
      agentStatusHooksEnabled && claudeEnabled
        ? isClaudeSideloadingRefused({
            configDir: readEnvironmentVariable(env, 'CLAUDE_CONFIG_DIR', process.platform),
            env: { ...process.env, ...env },
            machineOnly: isWsl
          })
        : Promise.resolve(false)
    ])
    await readPersistedWindowsPathSegmentsAsync()
    buildPtyHostEnv(sessionId, env, {
      isPackaged: getAppEnvironment().isPackaged(),
      resourcesPath: process.resourcesPath,
      userDataPath: getAppEnvironment().getPath('userData'),
      wslHookRelay,
      launchCommand,
      launchAgent: isTuiAgent(args.launchAgent) ? args.launchAgent : undefined,
      shellPath: args.shellOverride,
      isWsl,
      wslDistro,
      agentStatusHooksEnabled,
      agentsOnPath,
      claudeSubagentNavigationEnabled: ptySettings?.claudeSubagentNavigationEnabled,
      claudeSideloadRefused,
      disabledTuiAgents: ptySettings?.disabledTuiAgents,
      networkProxySettings: ptySettings,
      routeBrowserOpensToClient: deps.runtime?.shouldRelayTerminalBrowserOpens?.(),
      deferGitConfigGuardToDaemon:
        args.provider.supportsGitCredentialGuardHost?.(sessionId) === true
    })
    stampWslOrchestrationCompatibilityHost(
      env,
      deps.runtime?.getOrchestrationCompatibilityHostId?.(),
      wslDistro
    )
    stampRuntimeSourceEnv(
      env,
      getRuntimeSourceStamp(deps.runtime, getAppEnvironment().getPath('userData'))
    )
    promoteAgentTeamsShimPath(env, args.requestedAgentTeamsPath)
    if (process.platform === 'win32' && env[SETUP_AGENT_SEQUENCE_SETUP_SCRIPT_ENV]) {
      // Why: same-protocol daemons from older builds don't add this WSLENV entry themselves.
      addWslEnvKeys(env, [SETUP_AGENT_SEQUENCE_SETUP_SCRIPT_ENV])
    }
  } catch (err) {
    // Host prep creates hook/extension state; only this request's minted ID is safe to sweep.
    if (args.mintedSessionId) {
      clearProviderPtyState(sessionId)
    }
    throw err
  }
  return { ...hostEnv, env }
}
