import { createClaudeSessionResumeState } from '../scanners/claude/session-scanner-primary-parsers'
import { isOrcaJournalSessionPath } from '../../../shared/ai-vault/session-display/orca-journal-session-path'
import type { ResumableSessionParseState, SessionFileCandidate } from '../session-scanner-types'
import type { TranscriptMessageSink } from '../transcripts/session-transcript-consumers'

// Resume only append-only folds; return factories so cached resumes avoid allocating throwaway state.
export function resumableStateFactoryFor(
  candidate: SessionFileCandidate
): ((messages: TranscriptMessageSink) => ResumableSessionParseState) | null {
  if (isOrcaJournalSessionPath(candidate.file.path)) {
    return null
  }
  switch (candidate.agent) {
    case 'claude':
      return (messages) => createClaudeSessionResumeState(candidate.file, messages)
    case 'opencode':
    case 'opencode2':
      return null
  }
}
