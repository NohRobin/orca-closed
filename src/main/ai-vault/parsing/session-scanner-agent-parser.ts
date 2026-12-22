import {
  throwIfAiVaultScanCancelled,
  waitForAiVaultScan
} from '../scan-lifecycle/ai-vault-scan-cancellation'
import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { splitOpenCodeSqliteCandidate } from '../../../shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import {
  captureForHost,
  parseForHost
} from '../scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'
import { parseClaudeSessionFile } from '../scanners/claude/session-scanner-primary-parsers'
import { splitOrcaJournalSessionPath } from '../../../shared/ai-vault/session-display/orca-journal-session-path'
import { parseOrcaJournalSession } from '../scanners/orca-journal/session-scanner-orca-journal-parser'
import { parseOpenCodeSessionFile } from '../scanners/opencode/session-scanner-opencode-parser'
import type { SqliteReaderAgent } from '../scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-protocol'
import type { SessionFileCandidate } from '../session-scanner-types'
import type { TranscriptMessageSink } from '../transcripts/session-transcript-consumers'
import type { SkippedTranscriptRecord } from '../transcripts/session-transcript-record-budget'

/** Listing needs only a preview; active message sinks require the full transcript. */
async function readOpenCodeSqliteCandidate(
  sqliteCandidate: { dbPath: string; sessionId: string },
  platform: NodeJS.Platform,
  messages?: TranscriptMessageSink,
  signal?: AbortSignal,
  agent?: SqliteReaderAgent
): Promise<AiVaultSession | null> {
  throwIfAiVaultScanCancelled(signal)
  const request = { ...sqliteCandidate, platform, signal, agent }
  if (!messages?.active) {
    const session = await waitForAiVaultScan(parseForHost(request), signal)
    throwIfAiVaultScanCancelled(signal)
    return session
  }
  const result = await waitForAiVaultScan(captureForHost(request), signal)
  if (result.incomplete) {
    messages.markIncomplete?.()
    return result.session
  }
  for (const message of result.messages) {
    throwIfAiVaultScanCancelled(signal)
    messages.push(message)
    await waitForAiVaultScan(messages.drain?.() ?? Promise.resolve(), signal)
  }
  throwIfAiVaultScanCancelled(signal)
  return result.session
}

export async function parseAgentSessionFile(
  candidate: SessionFileCandidate,
  platform: NodeJS.Platform,
  messages?: TranscriptMessageSink,
  signal?: AbortSignal,
  _onSkippedRecords?: (records: SkippedTranscriptRecord[]) => void
): Promise<AiVaultSession | null> {
  const orcaJournal = splitOrcaJournalSessionPath(candidate.file.path)
  if (orcaJournal) {
    return parseOrcaJournalSession({
      ...orcaJournal,
      platform,
      signal,
      folderWorkspacePathsById: candidate.folderWorkspacePathsById
    })
  }
  switch (candidate.agent) {
    case 'claude':
      return parseClaudeSessionFile(candidate.file, platform, messages)
    case 'opencode': {
      // Synthetic db#id paths identify SQLite sessions; real paths retain the legacy JSON parser.
      const sqliteCandidate = splitOpenCodeSqliteCandidate(candidate.file.path)
      if (sqliteCandidate) {
        return readOpenCodeSqliteCandidate(sqliteCandidate, platform, messages, signal)
      }
      return parseOpenCodeSessionFile(candidate.file, platform, messages, signal)
    }
    case 'opencode2': {
      const sqliteCandidate = splitOpenCodeSqliteCandidate(candidate.file.path)
      if (sqliteCandidate) {
        return readOpenCodeSqliteCandidate(sqliteCandidate, platform, messages, signal, 'opencode2')
      }
      return null
    }
  }
}
