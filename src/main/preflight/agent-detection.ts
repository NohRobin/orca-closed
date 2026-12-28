// Runtime preflight must stay independent of ipcMain registration.
import type {
  PathSource,
  ShellHydrationFailureReason
} from '../../shared/shell/launch/shell-path-hydration-types'
import {
  hydrateShellPath,
  mergePathSegments
} from '../startup/shell-environment/hydrate-shell-path'
import { getGiteaAuthStatus } from '../gitea/auth-status'
import type { WslPreflightTarget } from '../ipc/preflight/preflight-wsl-agent-detection'
import {
  getPreflightWslTarget,
  type PreflightRuntimeContext
} from '../ipc/preflight/preflight-runtime-target'

export type { PreflightRuntimeContext }
import { refreshAgentCommandSearchPath } from '../ipc/command-path/agent-detection-shell-path'
import {
  findRunnableLocalCommand,
  isCommandAvailable
} from '../ipc/preflight/preflight-command-exec'
import {
  detectRemoteWindowsTerminalCapabilities,
  type RemoteWindowsTerminalCapabilities
} from '../ipc/preflight/preflight-remote-windows-terminal-capabilities'
import { invalidateWslGuestEnvironment } from '../wsl/execution/wsl-guest-environment'
import { prunePreflightWslCache } from '../wsl/discovery/preflight-wsl-cache'
import { assertWslDistroRunningForExec } from '../wsl/discovery/wsl-background-exec-gate'
import {
  detectInstalledAgents,
  type InstalledAgentDetectionOptions
} from './installed-agent-detection'
export { detectAgentCommandsOnHost } from './agent-command-detection'
export {
  detectInstalledAgents,
  detectInstalledAgentsWithShellPathHydration
} from './installed-agent-detection'

import type { PreflightStatus } from './preflight-status'
export type { PreflightStatus }

export { detectRemoteWindowsTerminalCapabilities }
export type { RemoteWindowsTerminalCapabilities }

const LOCAL_UNREADY_PREFLIGHT_TTL_MS = 30_000
const WSL_PREFLIGHT_CACHE_TTL_MS = 30_000
let cachedLocal: { result: PreflightStatus; expiresAt: number } | null = null
const MAX_WSL_PREFLIGHT_DISTRO_ENTRIES = 128
const cachedByWslDistro = new Map<string, { result: PreflightStatus; expiresAt: number }>()
const preflightInFlight = new Map<string, Promise<PreflightStatus>>()

// Per-key generations and reset epochs prevent older probes repopulating refreshed/cleared caches.
const latestPreflightRun = new Map<string, number>()
let preflightRunCounter = 0
let preflightCacheEpoch = 0

const LOCAL_PREFLIGHT_CACHE_KEY = 'local'

function preflightCacheKey(wslTarget: WslPreflightTarget | null): string {
  return wslTarget ? `wsl:${wslTarget.distro ?? ''}` : LOCAL_PREFLIGHT_CACHE_KEY
}

/** @internal - tests need a clean preflight cache between cases. */
export function _resetPreflightCache(): void {
  cachedLocal = null
  cachedByWslDistro.clear()
  preflightInFlight.clear()
  latestPreflightRun.clear()
  // In-flight probes must not repopulate the cleared cache.
  preflightCacheEpoch += 1
}

type CommandRuntime = {
  installed: boolean
  wslTarget?: WslPreflightTarget
  binary?: string
}

async function detectCommandRuntime(
  command: 'git',
  context?: PreflightRuntimeContext
): Promise<CommandRuntime> {
  const wslTarget = getPreflightWslTarget(context)
  if (wslTarget) {
    return (await isCommandAvailable(command, wslTarget))
      ? { installed: true, wslTarget }
      : { installed: false }
  }
  const probe = await findRunnableLocalCommand(command, { terminationBarrier: false })
  return probe.status === 'available'
    ? { installed: true, binary: probe.binary }
    : { installed: false }
}

export type RefreshAgentsResult = {
  agents: string[]
  addedPathSegments: string[]
  /** False means detection used existing PATH after shell failure. */
  shellHydrationOk: boolean
  /** Distinguish shell-hydrated PATH from the packaged seed for missing-agent triage. */
  pathSource: PathSource
  pathFailureReason: ShellHydrationFailureReason
}

/** Refresh login-shell PATH so newly installed CLIs appear without restarting Orca. */
export async function refreshShellPathAndDetectAgents(
  context?: PreflightRuntimeContext,
  options?: InstalledAgentDetectionOptions,
  force: boolean | 'if-idle' = true
): Promise<RefreshAgentsResult> {
  const wslTarget = getPreflightWslTarget(context)
  if (wslTarget) {
    // Discard cached guest PATH before detecting a newly installed WSL CLI.
    invalidateWslGuestEnvironment(wslTarget.distro)
    const agents = await detectInstalledAgents(context, options)
    return {
      agents,
      addedPathSegments: [],
      shellHydrationOk: true,
      pathSource: 'sync_seed_only',
      pathFailureReason: 'none'
    }
  }

  const hydration = await hydrateShellPath({ force })
  const added = hydration.ok ? mergePathSegments(hydration.segments) : []
  if (force === true && process.platform === 'win32') {
    await refreshAgentCommandSearchPath(true, context)
  }
  const agents = await detectInstalledAgents(context, options)
  return {
    agents,
    addedPathSegments: added,
    shellHydrationOk: hydration.ok,
    pathSource: hydration.ok ? 'shell_hydrate' : 'sync_seed_only',
    pathFailureReason: hydration.failureReason
  }
}

export async function runPreflightCheck(
  force = false,
  context?: PreflightRuntimeContext
): Promise<PreflightStatus> {
  return readPreflightStatus(force, context)
}

async function readPreflightStatus(
  force: boolean,
  context: PreflightRuntimeContext | undefined
): Promise<PreflightStatus> {
  const wslTarget = getPreflightWslTarget(context)
  const cacheKey = preflightCacheKey(wslTarget)
  prunePreflightWslCache(
    cachedByWslDistro,
    latestPreflightRun,
    Date.now(),
    MAX_WSL_PREFLIGHT_DISTRO_ENTRIES
  )

  if (!force) {
    if (wslTarget) {
      const entry = cachedByWslDistro.get(cacheKey)
      if (entry && entry.expiresAt > Date.now()) {
        return entry.result
      }
    } else if (cachedLocal && cachedLocal.expiresAt > Date.now()) {
      return cachedLocal.result
    }
    const inFlight = preflightInFlight.get(cacheKey)
    if (inFlight) {
      return inFlight
    }
  }

  const runId = ++preflightRunCounter
  const epochAtStart = preflightCacheEpoch
  latestPreflightRun.set(cacheKey, runId)

  const previousLocalStatus = !force && !wslTarget ? cachedLocal?.result : undefined
  const run = executePreflightCheck(force, context, wslTarget, previousLocalStatus)
  preflightInFlight.set(cacheKey, run)
  try {
    const result = await run
    // Superseded/reset probes may answer their caller but cannot populate the cache.
    const isCurrent =
      latestPreflightRun.get(cacheKey) === runId && epochAtStart === preflightCacheEpoch
    if (isCurrent) {
      if (wslTarget) {
        cachedByWslDistro.set(cacheKey, {
          result,
          expiresAt: Date.now() + WSL_PREFLIGHT_CACHE_TTL_MS
        })
        prunePreflightWslCache(
          cachedByWslDistro,
          latestPreflightRun,
          Date.now(),
          MAX_WSL_PREFLIGHT_DISTRO_ENTRIES
        )
      } else {
        cachedLocal = {
          result,
          expiresAt:
            result.git.installed && result.gitea?.authenticated
              ? Infinity
              : Date.now() + LOCAL_UNREADY_PREFLIGHT_TTL_MS
        }
      }
    }
    return result
  } finally {
    // A newer forced probe must remain joinable after this older probe settles.
    if (preflightInFlight.get(cacheKey) === run) {
      preflightInFlight.delete(cacheKey)
    }
  }
}

async function executePreflightCheck(
  force: boolean,
  context: PreflightRuntimeContext | undefined,
  wslTarget: WslPreflightTarget | null,
  previousLocalStatus: PreflightStatus | undefined
): Promise<PreflightStatus> {
  if (wslTarget) {
    // Mounts and polls must not start a stopped distro (E9); window focus and retry clicks wake it.
    await assertWslDistroRunningForExec(wslTarget.distro)
  }
  await refreshAgentCommandSearchPath(force, context)

  const [git, gitea] = await Promise.all([
    previousLocalStatus?.git ?? detectCommandRuntime('git', context),
    previousLocalStatus ? previousLocalStatus.gitea : getGiteaAuthStatus()
  ])

  return {
    git: { installed: git.installed },
    gitea
  }
}
