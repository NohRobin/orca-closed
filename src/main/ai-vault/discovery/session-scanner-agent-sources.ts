import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AiVaultAgent } from '../../../shared/ai-vault/contracts/ai-vault-types'
import type { AiVaultFileDeletableAgent } from '../../../shared/ai-vault/contracts/ai-vault-session-deletion'

import { claudeProjectsRootDirs } from './session-scanner-roots'
import { isClaudeProjectBucketDirectory } from '../scanners/claude/claude-project-dir-encoding'
import type { AiVaultScanOptions, FileWithMtime } from '../session-scanner-types'
import { normalizeAgentSessionsDir } from './agent-session-directories'

export const DEFAULT_CODEX_HOME_DIR = join(homedir(), '.codex')
export function piSessionHistorySessionsDir(): string {
  return normalizeAgentSessionsDir(
    process.env.PI_CODING_AGENT_DIR?.trim() || join(homedir(), '.pi', 'agent', 'sessions'),
    '.pi'
  )
}

/** Shared discovery rules constrain which paths the delete validator accepts. */
export type AiVaultAgentSource = {
  // Resolve lazily: module-time Grok resolution breaks cross-chunk initialization ordering.
  rootDirs: (options: AiVaultScanOptions, wslHomeDirs: readonly string[]) => string[]
  extensions: readonly string[]
  filePredicate?: (filePath: string) => boolean
  selectFiles?: (files: readonly FileWithMtime[]) => FileWithMtime[]
  // Sidecar stats affect freshness and recency; async resolution supports non-derived paths.
  contentDependencyPath?: (filePath: string) => string | undefined | Promise<string | undefined>
  // Return false to skip a directory; depth 0 is a child of the root.
  directoryPredicate?: (name: string, depth: number) => boolean
  // Share the per-agent limit across alternate roots for one install.
  mergeRootDiscoveries?: boolean
  // Skip a root that resolves (symlink or junction) to an earlier one.
  dedupeRealRootDirs?: boolean
}

type AiVaultAgentSourceTable = Record<AiVaultFileDeletableAgent, AiVaultAgentSource> &
  Partial<Record<AiVaultAgent, AiVaultAgentSource>>

// OpenCode uses dedicated discovery for its storage layout.
export const AI_VAULT_AGENT_SOURCES: AiVaultAgentSourceTable = {
  claude: {
    rootDirs: (options, wslHomeDirs) =>
      claudeProjectsRootDirs({
        claudeProjectsDir: options.claudeProjectsDir,
        wslHomeDirs,
        claudeProfileProjectsDirs: options.claudeProfileProjectsDirs
      }),
    extensions: ['.jsonl'],
    // Subagent transcripts are read under their parent instead of duplicating History rows.
    directoryPredicate: isClaudeProjectBucketDirectory,
    // Account homes link their projects folder to the user's shared one.
    dedupeRealRootDirs: true
  }
}

export function sessionDeleteAgentSource(agent: AiVaultFileDeletableAgent): AiVaultAgentSource {
  return AI_VAULT_AGENT_SOURCES[agent]
}

// The Pi walk labels the OMP transcripts it reads, so an OMP row can sit under Pi's roots too.
export function sessionRowRootDirs(
  agent: AiVaultFileDeletableAgent,
  options: AiVaultScanOptions,
  wslHomeDirs: readonly string[]
): string[] {
  const roots = sessionDeleteAgentSource(agent).rootDirs(options, wslHomeDirs)
  return roots
}
