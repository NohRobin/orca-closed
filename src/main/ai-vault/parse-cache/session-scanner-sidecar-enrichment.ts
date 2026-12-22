import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { buildAiVaultResumeCommand } from '../../../shared/ai-vault/resume/ai-vault-resume-command'
import { generatedSessionTitle } from '../parsing/session-scanner-accumulator'
import type { SessionFileCandidate } from '../session-scanner-types'

/** Reapply sibling metadata to the transcript fold so rewritten sidecars replace earlier enrichment. */

export type SidecarEnrichment = {
  session: AiVaultSession | null
  /** Keep unreadable sidecars unknown so later scans retry. */
  refused: boolean
}

// Re-enrichment changes only these fields; retain other cached metadata and no-op identity.
export function reuseUnchangedSidecarSession(
  previous: AiVaultSession | null,
  next: AiVaultSession | null
): AiVaultSession | null {
  if (!previous || !next) {
    return next
  }
  if (
    previous.title === next.title &&
    previous.cwd === next.cwd &&
    previous.createdAt === next.createdAt &&
    previous.updatedAt === next.updatedAt &&
    previous.resumeCommand === next.resumeCommand &&
    previous.model === next.model &&
    previous.totalTokens === next.totalTokens
  ) {
    return previous
  }
  return {
    ...previous,
    title: next.title,
    cwd: next.cwd,
    createdAt: next.createdAt,
    updatedAt: next.updatedAt,
    resumeCommand: next.resumeCommand,
    model: next.model,
    totalTokens: next.totalTokens
  }
}

export function sidecarEnrichesWithoutReparse(_candidate: SessionFileCandidate): boolean {
  return false
}

export async function enrichSessionFromSidecar(
  _candidate: SessionFileCandidate,
  foldSession: AiVaultSession | null,
  _platform: NodeJS.Platform,
  _signal?: AbortSignal
): Promise<SidecarEnrichment> {
  return { session: foldSession, refused: false }
}

/** Fills only what the transcript never recorded; its own records always win. */
export function mergeCursorChatMeta(
  session: AiVaultSession,
  meta: {
    title: string | null
    cwd: string | null
    createdAt: string | null
    updatedAt: string | null
  },
  platform: NodeJS.Platform
): AiVaultSession {
  const named = session.title !== generatedSessionTitle(session.agent, session.sessionId)
  const cwd = session.cwd ?? meta.cwd
  const merged: AiVaultSession = {
    ...session,
    title: named ? session.title : (meta.title ?? session.title),
    cwd,
    createdAt: session.createdAt ?? meta.createdAt,
    updatedAt: session.updatedAt ?? meta.updatedAt
  }
  if (cwd === session.cwd) {
    return merged
  }
  return {
    ...merged,
    resumeCommand: buildAiVaultResumeCommand({
      agent: merged.agent,
      sessionId: merged.sessionId,
      resumeFilePath: merged.filePath,
      cwd,
      platform
    })
  }
}
