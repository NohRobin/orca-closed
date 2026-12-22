import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { getConnectionIdFromState } from '@/lib/workspace/ownership/connection-owner-resolution'
import { useAppStore } from '@/store/index'
import { buildAgentResumeStartupPlan } from '../../../../../shared/agent-launch/startup/tui-agent-resume-startup'
import {
  resolveRuntimeHostReportedPlatform,
  resolveRuntimeHostTerminalWindowsShell,
  resolveSshHostReportedPlatform,
  resolveAgentResumeLaunchTarget
} from '@/lib/agent-session/resume/agent-resume-launch-target'
import type { AgentResumeLaunchTarget } from '@/lib/agent-session/resume/agent-resume-launch-target'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { runtimeEnvironmentIdUnlessTwin } from '@/lib/workspace/ownership/resolve-owner'
import {
  createLocalRuntimeProjectLookup,
  getLocalProjectExecutionRuntimeContext,
  type LocalRuntimeProjectLookup
} from '@/runtime/hosts/preflight/local-preflight-context'
import { getIndexedReposById } from '@/store/repos/repository-catalog-index'
import { repoMatchesHostIdentity } from '@/store/repos/repo-host-identity'
import { isSessionHeldByAnotherPane } from '@/lib/agent-session/identity/claude-session-pane-holders'
import { makePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { normalizeAgentProviderSession } from '../../../../../shared/agent-session/lifecycle/agent-session-resume'
import type {
  AgentProviderSessionMetadata,
  SleepingAgentLaunchConfig
} from '../../../../../shared/agent-session/lifecycle/agent-session-resume'
import { resolveResumeLaunchRecipe } from '../../../../../shared/agent-launch/choices/resume-launch-recipe'

import type { AppState } from '@/store/types'
import type { AccountRestartAgent } from '@/store/terminals/terminal-contracts'
import type { ProjectExecutionRuntimeResolution } from '../../../../../shared/execution-host/project-execution-runtime'

export type AgentAccountRestartStartup = {
  command: string
  startupCommandDelivery: 'shell-ready'
  launchAgent: AccountRestartAgent
  env?: Record<string, string>
  launchConfig?: SleepingAgentLaunchConfig
  resumeProviderSession?: AgentProviderSessionMetadata
}

export type AccountRestartStartupLookupCache = {
  projectLookup: LocalRuntimeProjectLookup
  projectRuntimeByWorktreeId: Map<string, ProjectExecutionRuntimeResolution | undefined>
}

export function createAccountRestartStartupLookupCache(
  state: Pick<AppState, 'projects'>
): AccountRestartStartupLookupCache {
  return {
    projectLookup: createLocalRuntimeProjectLookup(state.projects),
    projectRuntimeByWorktreeId: new Map()
  }
}

function readCachedLocalProjectRuntime(
  state: AppState,
  worktreeId: string,
  lookupCache?: AccountRestartStartupLookupCache
): ProjectExecutionRuntimeResolution | undefined {
  if (!lookupCache) {
    return getLocalProjectExecutionRuntimeContext(state, worktreeId)
  }
  if (lookupCache.projectRuntimeByWorktreeId.has(worktreeId)) {
    return lookupCache.projectRuntimeByWorktreeId.get(worktreeId)
  }
  const resolved = getLocalProjectExecutionRuntimeContext(
    state,
    worktreeId,
    undefined,
    undefined,
    undefined,
    lookupCache.projectLookup
  )
  lookupCache.projectRuntimeByWorktreeId.set(worktreeId, resolved)
  return resolved
}

type AccountRestartPane = {
  tabId: string
  leafId: string
  worktreeId: string
  shellOverride?: string
  /** Pre-located tab startupCwd (normalized as string | null) to skip per-candidate tabs.find scans. */
  startupCwd?: string | null
  /** Optional per-pass index cache for bulk freshness evaluation in O(N + R + P). */
  lookupCache?: AccountRestartStartupLookupCache
}

type AccountRestartTarget = Pick<AccountRestartPane, 'worktreeId' | 'shellOverride'>

/**
 * The resume startup for the pane's own session, or null when it has none to name.
 * Capture it before restart clears the old pane's status.
 */
export function resolveAgentAccountRestartResumeStartup(
  agent: AccountRestartAgent,
  args: AccountRestartPane
): AgentAccountRestartStartup | null {
  const state = useAppStore.getState()
  const paneKey = makePaneKey(args.tabId, args.leafId)
  const entry = state.agentStatusByPaneKey.get(paneKey)
  const sleeping = state.sleepingAgentSessionsByPaneKey[paneKey]
  const agentType = entry?.agentType ?? sleeping?.agent
  if (agentType !== agent) {
    return null
  }
  const providerSession =
    normalizeAgentProviderSession(entry?.providerSession) ??
    normalizeAgentProviderSession(sleeping?.agent === agent ? sleeping.providerSession : undefined)
  if (!providerSession) {
    return null
  }
  const projectRuntime = readCachedLocalProjectRuntime(state, args.worktreeId, args.lookupCache)
  // A live invocation takes the one decision's answer, none included.
  const launchConfig = entry
    ? state.getAgentLaunchConfigForStatusEntry(entry)
    : sleeping?.agent === agent
      ? sleeping.launchConfig
      : undefined
  const resumeTarget = resolveAccountRestartLaunchTarget(state, args, projectRuntime)
  const resolvedTabStartupCwd =
    args.startupCwd !== undefined
      ? (args.startupCwd ?? undefined)
      : state.tabsByWorktree[args.worktreeId]?.find((tab) => tab.id === args.tabId)?.startupCwd
  const startupPlan = buildAgentResumeStartupPlan({
    agent,
    providerSession,
    cmdOverrides: state.settings?.agentCmdOverrides ?? {},
    ...resolveResumeLaunchRecipe(launchConfig, agent, providerSession),
    platform: resumeTarget.platform,
    agentHostPlatform: resumeTarget.agentHostPlatform,
    shell: resumeTarget.shell,
    // Both restart executors spawn in the tab's start folder.
    launchCwd:
      resolvedTabStartupCwd ??
      state.getKnownWorktreeById(
        args.worktreeId,
        getExecutionHostIdForWorktree(state, args.worktreeId)
      )?.path
  })
  if (!startupPlan) {
    return null
  }
  return {
    startupCommandDelivery: 'shell-ready',
    launchAgent: agent,
    command: startupPlan.launchCommand,
    ...(startupPlan.env ? { env: startupPlan.env } : {}),
    launchConfig: startupPlan.launchConfig,
    // Main repins launch home only when the spawn names its resumed session; keep that identity with the account move.
    resumeProviderSession: providerSession
  }
}

export function buildPaneAccountRestartStartup(
  agent: AccountRestartAgent,
  args: AccountRestartPane
): AgentAccountRestartStartup | null {
  const resume = resolveAgentAccountRestartResumeStartup(agent, args)
  const sessionId = resume?.resumeProviderSession?.id
  // Why here: another pane may have resumed the session since the restart was queued.
  if (
    agent === 'claude' &&
    sessionId &&
    isSessionHeldByAnotherPane(
      useAppStore.getState(),
      makePaneKey(args.tabId, args.leafId),
      sessionId
    )
  ) {
    return null
  }
  return resume
}

function resolveAccountRestartLaunchTarget(
  state: AppState,
  args: AccountRestartTarget,
  projectRuntime: ProjectExecutionRuntimeResolution | undefined
): AgentResumeLaunchTarget {
  const executionHostId = getExecutionHostIdForWorktree(state, args.worktreeId)
  const worktree = state.getKnownWorktreeById(args.worktreeId, executionHostId)
  const repo = worktree
    ? getIndexedReposById(state.repos, worktree.repoId).find((entry) =>
        repoMatchesHostIdentity(entry, worktree.repoId, executionHostId)
      )
    : null
  // Why: a folder or nested-SSH workspace on a server runs on its SSH target, not the server.
  const connectionId = repo?.connectionId ?? getConnectionIdFromState(state, args.worktreeId)
  return resolveAgentResumeLaunchTarget({
    projectRuntime,
    connectionId,
    executionHostId,
    worktreePath: worktree?.path,
    terminalWindowsShell: state.settings?.terminalWindowsShell,
    tabShellOverride: args.shellOverride,
    remotePlatform: resolveSshHostReportedPlatform(
      state,
      executionHostId,
      runtimeEnvironmentIdUnlessTwin(state, args.worktreeId),
      connectionId
    ),
    runtimeHostPlatform: resolveRuntimeHostReportedPlatform(readRuntimeStatuses(), executionHostId),
    runtimeHostTerminalWindowsShell: resolveRuntimeHostTerminalWindowsShell(
      readRuntimeStatuses(),
      executionHostId
    )
  })
}
