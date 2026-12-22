import { claudeProfileHistoryDirs } from '../claude-accounts/profiles/routing/claude-profile-installed-router'
import type { AgentType } from '../../shared/agent-status/contracts/agent-status-types'
import {
  resolveNativeChatTranscriptAgent,
  type NativeChatTranscriptAgent
} from '../../shared/native-chat/native-chat-agent-support'
import { isWslUncPath } from '../../shared/file-access/wsl-paths'
import { claudeProjectsHostDirs, uniqueDirs } from '../ai-vault/discovery/session-scanner-roots'
import { isAcceptedHookTranscriptPath } from './transcript-discovery/hook-transcript-path'
import {
  needsWslHostResolution,
  toHostReadableTranscriptPath,
  wslAgentSessionsDirs
} from './transcript-discovery/host-readable-transcript-path'
import type { SessionIdLookupAgent } from './transcript-discovery/session-file-id-layouts'
import { findWslSessionPath } from './transcript-discovery/wsl-session-path-scan'
import {
  findHostSessionFile,
  type HostSessionLookupOptions
} from './transcript-discovery/session-file-host-lookup'
import { parseSshTranscriptPath } from './transcript-filesystem/ssh-transcript-path'
import { wslTranscriptFsRefusal } from './transcript-filesystem/wsl-transcript-fs-error'
import type { WslTranscriptFsError } from './transcript-filesystem/wsl-transcript-fs-error'

// Read shared discovery roots per call; preference order prevents cross-account matches.
function claudeProjectsDirs(): string[] {
  return uniqueDirs([...claudeProjectsHostDirs(), ...claudeProfileHistoryDirs('projects')])
}

export type ResolveSessionFileOptions = {
  strictErrors?: boolean
  assertCurrent?: () => void
  claudeProjectsDir?: string
  /** Probe this cwd's project bucket first in each host root. */
  cwd?: string
  /** Hook paths are authoritative: Claude filenames may differ from its reported session ID. */
  transcriptPath?: string
  /** Restrict exact-path resolution to this attested guest. */
  wslDistro?: string
  /** Search only this machine's stores, never running WSL distros. */
  hostOnly?: boolean
}

/** Prefer hook paths, then provider-specific ID lookup; null means no matching transcript. */
export async function resolveSessionFilePath(
  agent: AgentType,
  sessionId: string,
  options: ResolveSessionFileOptions = {},
  signal?: AbortSignal
): Promise<string | null> {
  signal?.throwIfAborted()
  const transcriptAgent = resolveNativeChatTranscriptAgent(agent)
  if (!transcriptAgent || transcriptAgent === 'opencode') {
    return null
  }
  let unavailable: WslTranscriptFsError | undefined
  const hookPath = options.transcriptPath?.trim()
  const jsonlHookPath = hookPath && isAcceptedHookTranscriptPath(hookPath) ? hookPath : undefined
  // SSH paths are readable only on their attested host; never fall back to this machine.
  if (hookPath && parseSshTranscriptPath(hookPath)) {
    return jsonlHookPath ?? null
  }
  if (jsonlHookPath) {
    try {
      const hostReadable = await toHostReadableTranscriptPath(jsonlHookPath, {
        signal,
        wslDistro: options.wslDistro
      })
      if (hostReadable) {
        return hostReadable
      }
    } catch (error) {
      signal?.throwIfAborted()
      // Preserve incomplete-probe refusal unless ID lookup finds a valid hit.
      unavailable = wslTranscriptFsRefusal(error)
    }
  }

  // Guest hook paths remain authoritative without attestation; never cross to host/other-distro ID matches.
  if (hookPath && needsWslHostResolution(hookPath)) {
    if (unavailable) {
      throw unavailable
    }
    return null
  }

  // Attested WSL sessions cannot fall back to host or other-distro ID matches.
  if (options.wslDistro?.trim()) {
    if (unavailable) {
      throw unavailable
    }
    return null
  }

  // Host hook paths prove a host-launched agent, so its transcript cannot be in a guest.
  const wslTier = !jsonlHookPath && !options.hostOnly
  const resolved = await resolveSessionFileById(
    transcriptAgent,
    sessionId,
    options,
    wslTier,
    signal
  )
  if (!resolved && unavailable) {
    throw unavailable
  }
  return resolved
}

async function resolveSessionFileById(
  transcriptAgent: NativeChatTranscriptAgent,
  sessionId: string,
  options: ResolveSessionFileOptions,
  wslTier: boolean,
  signal?: AbortSignal
): Promise<string | null> {
  if (transcriptAgent === 'opencode') {
    return null
  }
  const trimmedId = sessionId.trim()
  if (!trimmedId) {
    return null
  }

  // Explicit roots pin an account; fallback could silently read another account’s transcript.
  const override = options.claudeProjectsDir
  return resolveTiered(transcriptAgent, trimmedId, override ? [override] : claudeProjectsDirs(), {
    wslTier: wslTier && !override,
    cwd: options.cwd,
    signal,
    assertCurrent: options.assertCurrent,
    strictErrors: options.strictErrors
  })
}

/** Search preferred host roots, then running WSL distros. */
async function resolveTiered(
  agent: SessionIdLookupAgent,
  sessionId: string,
  hostDirs: readonly string[],
  options: HostSessionLookupOptions & { wslTier: boolean }
): Promise<string | null> {
  const { signal } = options
  const hit = await findFirstInDirs(agent, sessionId, hostDirs, options)
  if (hit || !options.wslTier) {
    return hit
  }
  signal?.throwIfAborted()
  // Defer WSL process/filesystem discovery until host roots miss.
  const wslDirs = (await wslAgentSessionsDirs(agent)).filter((dir) => !hostDirs.includes(dir))
  signal?.throwIfAborted()
  return findFirstInDirs(agent, sessionId, wslDirs, options)
}

// Each root finishes (cwd bucket, then every bucket) before the next, so account order still wins.
async function findFirstInDirs(
  agent: SessionIdLookupAgent,
  sessionId: string,
  dirs: readonly string[],
  options: HostSessionLookupOptions
): Promise<string | null> {
  const { signal, strictErrors } = options
  let unavailable: WslTranscriptFsError | undefined
  for (const dir of dirs) {
    try {
      const hit = isWslUncPath(dir)
        ? await findWslSessionPath(agent, dir, sessionId, signal)
        : await findHostSessionFile(agent, dir, sessionId, options)
      if (hit) {
        return hit
      }
    } catch (error) {
      signal?.throwIfAborted()
      if (strictErrors) {
        throw error
      }
      unavailable = wslTranscriptFsRefusal(error)
    }
  }
  // An incomplete scan cannot prove absence.
  if (unavailable) {
    throw unavailable
  }
  return null
}
