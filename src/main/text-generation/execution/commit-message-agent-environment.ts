import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import { applyClaudeEnvPatch } from '../../claude-accounts/runtime-auth/environment'
import { readShellStartupEnvVar } from '../../pty/shell-startup/shell-startup-env'
import {
  textGenerationFailure,
  type TextGenerationFailureFields
} from '../../../shared/text-generation/text-generation-failure-copy'
import {
  processEnvWithoutAgentSession,
  stripInheritedAgentSessionEnv
} from '../../../shared/agent-launch/startup/parent-agent-session-env'
import {
  applyClaudeOutboundGuardEnv,
  applyOpenCodeOutboundGuardEnv
} from '../../../shared/agent-launch/environment/agent-outbound-guard-env'

export type CommitMessageAgentEnvironmentResolvers = {
  prepareForClaudeLaunch?: (
    target?: CommitMessageAgentRuntimeTarget
  ) => Promise<ClaudeRuntimeAuthPreparation>
  /** The login-shell base env chats start from; a host-only source, never used for WSL. */
  resolveBaseEnvironment?: () => Promise<Record<string, string>>
}

export type CommitMessageAgentRuntimeTarget = {
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

function cloneProcessEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(processEnvWithoutAgentSession())) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  return env
}

function readInheritedOrShellEnvVar(
  name: string,
  sourceName: string,
  base: Record<string, string> | undefined
): string | undefined {
  // Prefer saved overlay source, then chat login-shell base, over inherited Orca values.
  return (
    process.env[sourceName] ??
    base?.[name] ??
    process.env[name] ??
    readShellStartupEnvVar(name, process.env.HOME, process.env.SHELL)
  )
}

function prepareShellConfigDirEnv(
  agentId: string,
  base: Record<string, string> | undefined
): { ok: true; env?: NodeJS.ProcessEnv } | null {
  if (agentId !== 'opencode' && agentId !== 'opencode2') {
    return null
  }
  const configVar = 'OPENCODE_CONFIG_DIR'
  const value = readInheritedOrShellEnvVar(configVar, 'ORCA_OPENCODE_SOURCE_CONFIG_DIR', base)
  const resolved = applyOpenCodeOutboundGuardEnv(
    { ...(base ?? cloneProcessEnv()), ...(value ? { [configVar]: value } : {}) },
    { platform: process.platform }
  )

  // Recover GUI-missing auth/config exports while preferring original sources over nested PTY overlays.
  return { ok: true, env: resolved }
}

async function resolveHostBaseEnv(
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined
): Promise<Record<string, string> | undefined> {
  if (!resolvers?.resolveBaseEnvironment) {
    return undefined
  }
  try {
    return { ...(await resolvers.resolveBaseEnvironment()) }
  } catch (error) {
    console.error('[commit-message] Failed to resolve the login-shell environment:', error)
    return undefined
  }
}

/** No target means a host-binary spawn; resolvers must not fall back to the WSL account policy. */
export async function prepareLocalCommitMessageAgentEnv(
  agentId: string,
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined,
  spawnTarget?: CommitMessageAgentRuntimeTarget
): Promise<{ ok: true; env?: NodeJS.ProcessEnv } | ({ ok: false } & TextGenerationFailureFields)> {
  const target: CommitMessageAgentRuntimeTarget = spawnTarget ?? { runtime: 'host' }
  // Host agents need shell proxies/tokens; WSL resolves them in the guest.
  const hostBase = target.runtime === 'wsl' ? undefined : await resolveHostBaseEnv(resolvers)
  // Shell-config agents short-circuit below; never put a Claude-style resolver agent on this path.
  const shellConfigEnv =
    target.runtime === 'wsl' ? null : prepareShellConfigDirEnv(agentId, hostBase)
  if (shellConfigEnv) {
    return shellConfigEnv
  }
  if (!resolvers && agentId !== 'claude') {
    return { ok: true }
  }
  const base = hostBase ?? cloneProcessEnv()
  stripInheritedAgentSessionEnv(base)
  if (agentId === 'claude') {
    applyClaudeOutboundGuardEnv(base, {
      platform: target.runtime === 'wsl' ? 'linux' : process.platform
    })
  }
  if (!resolvers) {
    return { ok: true, env: base }
  }

  try {
    if (agentId === 'claude' && resolvers.prepareForClaudeLaunch) {
      const preparation = await resolvers.prepareForClaudeLaunch(target)
      const env = applyClaudeOutboundGuardEnv(
        applyClaudeEnvPatch({ ...base }, preparation.envPatch),
        {
          platform: target.runtime === 'wsl' ? 'linux' : process.platform
        }
      )
      return { ok: true, env }
    }
  } catch (error) {
    console.error('[commit-message] Failed to prepare agent environment:', error)
    return { ok: false, ...textGenerationFailure('agentAccountPrepareFailed') }
  }

  return hostBase || agentId === 'claude' ? { ok: true, env: base } : { ok: true }
}
