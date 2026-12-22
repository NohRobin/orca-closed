import { homedir } from 'node:os'
import { SHORT_AGENT_TRUST_WRITE_DEADLINE_MS } from './agent-trust-write-deadline'
import type { AgentTrustPreset } from './agent-trust-presets'
import { resolveLocalClaudeTrustConfigAsync } from '../../claude/configuration/claude-folder-trust-file-async'
import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import type { AgentWorkspaceTrustSpawnRequest } from '../../../shared/agent-launch/permissions/agent-workspace-trust-spawn-request'
import { parseWslUncPath } from '../../../shared/file-access/wsl-paths'
import {
  overlayEnvironmentVariables,
  readEnvironmentVariable
} from '../../../shared/shell/launch/environment-overlay'
import { applyWorkspaceTrustOnThisHost } from './execution-host-workspace-trust'
import { getCachedWslHome } from '../../wsl/discovery/wsl-home-cache'

export type AgentTrustLaunchContext = {
  /** The final spawn env, either an overlay on `process.env` or complete when `envIsComplete` is true. */
  env: Record<string, string | undefined> | undefined
  /** True when `env` is already the child's complete environment and must not fall back to `process.env`. */
  envIsComplete?: boolean
  /** Managed-account auth prep for a Claude launch; names a WSL guest's config dir. */
  claudeAuth: ClaudeRuntimeAuthPreparation | null
  wslDistro: string | null
  /** SSH connection that runs the agent; null means this machine. */
  connectionId: string | null
}

export type AgentTrustSpawnFields = {
  agentWorkspaceTrust?: AgentWorkspaceTrustSpawnRequest
}

/** Homes an agent on this machine may read trust under; SSH hosts check their own. */
function localHomePaths(workspacePath: string, effectiveEnv: Record<string, string | undefined>) {
  const wslWorkspace = parseWslUncPath(workspacePath)
  // WSL agents need the guest’s home; an uncached home means no trust write.
  return wslWorkspace
    ? [getCachedWslHome(wslWorkspace.distro)]
    : [
        homedir(),
        readEnvironmentVariable(effectiveEnv, 'HOME', process.platform),
        readEnvironmentVariable(effectiveEnv, 'USERPROFILE', process.platform)
      ]
}

/** Best-effort trust on the execution host; failure or timeout leaves the agent to ask. */
export async function applyAgentWorkspaceTrust(
  preset: AgentTrustPreset,
  workspacePath: string,
  context: AgentTrustLaunchContext
): Promise<AgentTrustSpawnFields> {
  if (context.connectionId) {
    // Forward to the SSH relay so trust is written on the agent’s host.
    return { agentWorkspaceTrust: { workspacePath } }
  }
  await applyWorkspaceTrustOnThisHost(preset, workspacePath, () => {
    const effectiveEnv = context.envIsComplete
      ? (context.env ?? {})
      : overlayEnvironmentVariables(process.env, context.env, process.platform)
    return {
      homes: localHomePaths(workspacePath, effectiveEnv),
      claudeConfig: () =>
        resolveLocalClaudeTrustConfigAsync({
          workspacePath,
          env: effectiveEnv,
          claudeAuth: context.claudeAuth,
          wslDistro: context.wslDistro
        }),
      deadlineMs: SHORT_AGENT_TRUST_WRITE_DEADLINE_MS
    }
  })
  return {}
}
