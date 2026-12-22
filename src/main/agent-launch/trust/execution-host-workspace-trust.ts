import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import type { AgentTrustPreset } from './agent-trust-presets'
import { awaitAgentTrustWriteWithinDeadline } from './agent-trust-write-deadline'
import {
  type ClaudeTrustConfigTarget,
  grantClaudeWorkspaceTrust
} from '../../claude/configuration/claude-folder-trust-file'
import { resolveClaudeGitTrustRoot } from '../../claude/configuration/claude-git-trust-root'
import { isTooBroadToPreTrust } from '../../../shared/agent-launch/permissions/workspace-pretrust-scope'

/** Resolve trust on the agent’s execution host, including WSL guests and SSH relays. */
export type WorkspaceTrustHost = {
  /** Homes the agent may read trust under; with none known, an agent that inherits trust writes nothing. */
  homes: readonly (string | null | undefined)[]
  /** The config Claude reads on this host, or null when this host cannot tell. */
  claudeConfig: () => ClaudeTrustConfigTarget | null | Promise<ClaudeTrustConfigTarget | null>
  deadlineMs: number
}

/** The home an agent launched with `launchEnv` on this host resolves `~` to. */
export function launchedAgentHome(
  launchEnv: Record<string, string | undefined> | undefined
): string {
  return (
    readEnvironmentVariable(
      launchEnv ?? {},
      process.platform === 'win32' ? 'USERPROFILE' : 'HOME',
      process.platform
    ) || homedir()
  )
}

/** Never prewrite home/root trust for agents whose trust lookup includes descendants. */
export const AGENT_TRUST_INHERITS_FROM_A_HOME: Record<AgentTrustPreset, boolean> = {
  claude: true
}

/** Trust these agents’ starting folders; a workspace ancestor may not be a valid trust key. */
export const AGENT_TRUST_KEYED_BY_START_FOLDER: Record<AgentTrustPreset, boolean> = {
  claude: false
}

// Claude stores resolved paths; resolve also collapses .. when realpath fails.
async function withResolvedFormAsync(path: string): Promise<string[]> {
  try {
    return [path, resolve(path), await realpath(path)]
  } catch {
    return [path, resolve(path)]
  }
}

/** Compare raw and resolved forms because writers store realpaths. */
async function wouldTrustAHomeAsync(
  storedPath: string,
  homes: readonly string[]
): Promise<boolean> {
  const [storedForms, ...homeFormLists] = await Promise.all([
    withResolvedFormAsync(storedPath),
    ...homes.map(withResolvedFormAsync)
  ])
  const homeForms = homeFormLists.flat()
  return storedForms.some((form) => isTooBroadToPreTrust(form, homeForms))
}

async function writePreset(
  preset: AgentTrustPreset,
  storedPath: string,
  host: WorkspaceTrustHost,
  homes: readonly string[]
): Promise<void> {
  switch (preset) {
    case 'claude': {
      const target = await host.claudeConfig()
      if (target) {
        const gitRoot = await resolveClaudeGitTrustRoot(storedPath)
        const extraPaths =
          gitRoot && gitRoot !== storedPath && !(await wouldTrustAHomeAsync(gitRoot, homes))
            ? [gitRoot]
            : []
        await grantClaudeWorkspaceTrust(target, storedPath, extraPaths)
      }
    }
  }
}

/** Reject inherited home trust; failures and deadline misses leave the agent to ask. */
export async function applyWorkspaceTrustOnThisHost(
  preset: AgentTrustPreset,
  workspacePath: string,
  describeHost: () => WorkspaceTrustHost
): Promise<void> {
  try {
    const host = describeHost()
    const homes = host.homes.filter((home): home is string => Boolean(home))
    if (AGENT_TRUST_INHERITS_FROM_A_HOME[preset]) {
      if (homes.length === 0 || (await wouldTrustAHomeAsync(workspacePath, homes))) {
        return
      }
    }
    await awaitAgentTrustWriteWithinDeadline(writePreset(preset, workspacePath, host, homes), {
      preset,
      workspacePath,
      deadlineMs: host.deadlineMs
    })
  } catch (error) {
    console.warn(
      `[agent-trust] ${preset} trust for ${workspacePath} failed; the agent will ask`,
      error
    )
  }
}
