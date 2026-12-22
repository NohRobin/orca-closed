import type { AgentType } from '../../../../shared/agent-status/contracts/agent-status-types'
import type * as ids from '../../../../shared/agent-session/journal/agent-session-journal-identity'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { mayBeClaudeConversationRecord } from '../../transcript-decoding/transcript-line-decoders-claude'
import type { JournalReplacementItem } from '../context-epochs/journal-epoch-replacement'
import type { JournalPayloadLimits } from '../item-lifecycle/journal-payload-bounds'
import {
  adoptedTranscriptSourceObserver,
  type AdoptedTranscriptSource
} from './adopted-transcript-source'
import { createLegacyIdentityTracker } from './journal-legacy-identity'
import { readLegacyImportTranscript, TRANSCRIPT_DECODERS } from './journal-legacy-transcript-stream'
import { createNewestItemWindow } from './journal-newest-item-window'
import { replacementItem } from './journal-replacement-items'
import { MAX_LEGACY_IMPORT_RETAINED_BYTES } from './journal-transcript-import-limits'

/** Bound during decode so memory follows retained history rather than source-file size. */
export async function decodeJsonlReplacementItems(input: {
  filePath: string
  transcriptAgent: keyof typeof TRANSCRIPT_DECODERS
  agent: AgentType
  sessionId: string
  decodedMessageIdentities?: true
  source?: AdoptedTranscriptSource
  signal?: AbortSignal
  limits: JournalPayloadLimits
}): Promise<{ items: JournalReplacementItem[]; sourceEmpty: boolean }> {
  const source = input.source
    ? adoptedTranscriptSourceObserver({
        agent: input.agent,
        filePath: input.filePath,
        source: input.source,
        signal: input.signal
      })
    : null
  const tracker = createLegacyIdentityTracker({
    transcriptAgent: input.transcriptAgent,
    agent: input.agent,
    sessionId: input.sessionId
  })
  const toItem = (message: NativeChatMessage, identity: ids.AgentJournalItemIdentity) =>
    replacementItem(message, identity, input.limits)
  const retained = createNewestItemWindow(MAX_LEGACY_IMPORT_RETAINED_BYTES)
  let lineIndex = 0
  // A Claude file of metadata alone is one nothing was sent in; an undecodable turn still counts.
  let conversation = input.transcriptAgent !== 'claude'
  const { consumedBytes } = await readLegacyImportTranscript(input.filePath, (line, fallbackId) => {
    source?.observe(line)
    const currentLineIndex = lineIndex++
    const message = TRANSCRIPT_DECODERS[input.transcriptAgent](line, fallbackId)
    conversation ||= !!message || mayBeClaudeConversationRecord(line)
    if (message) {
      const identity = input.decodedMessageIdentities
        ? {
            provider: 'legacy' as const,
            agent: input.agent,
            sessionId: input.sessionId,
            recordId: message.id
          }
        : tracker.identify(line, currentLineIndex)
      retained.push(toItem(message, identity))
    }
    return null
  })
  // A file with no conversation adopts nothing, so it has no identity to prove.
  if (consumedBytes > 0 && conversation) {
    await source?.validate()
  }
  return { items: retained.items(), sourceEmpty: consumedBytes === 0 || !conversation }
}
