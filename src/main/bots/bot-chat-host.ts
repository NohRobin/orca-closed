import { randomUUID } from 'node:crypto'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { isRootAgentJournalItem } from '../../shared/agent-session/journal/agent-session-journal-producer'
import type { AgentSessionMutationEnvelope } from '../../shared/agent-session/agent-session-wire'
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import { computeAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import { createStructuredAgentSessionOperationId } from '../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { readAgentJournalTurn } from '../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  getStructuredAgentSessionHost,
  onStructuredAgentSessionHostChanged
} from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentTurnHost } from '../runtime/orchestration/turn-delivery/send-agent-turn'

export { chatPaneKey } from '../../shared/agent-session/view/structured-agent-session-projection'

export type ConversationSwitchRecord = Pick<
  AgentSessionRecord,
  'provider' | 'providerSwitchedAtFence' | 'stagedTargetSelection'
>

export type ConversationChat = StructuredAgentTurnHost &
  Pick<
    StructuredAgentSessionHost,
    | 'respondToPrompt'
    | 'cancel'
    | 'subscribeTurnCompletions'
    | 'journalReads'
    | 'currentWork'
    | 'publishedWork'
    | 'conversation'
  > & {
    deps: {
      store: {
        getConversation(sessionId: string): { currentFence: number; provider?: string } | null
        getRecord?(sessionId: string): ConversationSwitchRecord | null
      }
    }
  }

export type ConversationChatHost = {
  current: () => ConversationChat | null
  ensure: () => Promise<ConversationChat | null>
  onChanged: (listener: () => void) => () => void
}

export function runtimeChatHost(runtime: {
  ensureStructuredAgentSessionHost: () => Promise<void>
}): ConversationChatHost {
  return {
    current: getStructuredAgentSessionHost,
    ensure: async () => {
      await runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
      return getStructuredAgentSessionHost()
    },
    onChanged: onStructuredAgentSessionHostChanged
  }
}

export function chatIsIdle(chat: ConversationChat | null, sessionId: string): boolean {
  const work = chat?.publishedWork(sessionId)
  return !work || (!work.working && !work.actionablePrompts.length)
}

export type LocalChatDelivery =
  | { outcome: 'accepted' }
  | { outcome: 'refused'; reason: string }
  | { outcome: 'unknown'; reason: string }

export async function stopChat(
  chat: ConversationChat | null,
  session: { sessionId: string },
  signal?: AbortSignal
): Promise<LocalChatDelivery> {
  const work = await chat?.currentWork(session.sessionId)
  if (!chat || !work || (!work.working() && !work.hasActionablePrompt())) {
    return { outcome: 'accepted' }
  }
  const conversation = chat.deps.store.getConversation(session.sessionId)
  if (!conversation) {
    return { outcome: 'refused', reason: 'agent_not_reachable' }
  }
  if (signal?.aborted) {
    return { outcome: 'refused', reason: 'aborted' }
  }
  const mutation: AgentSessionMutationEnvelope = {
    sessionId: session.sessionId,
    clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
    expectedRuntimeFence: conversation.currentFence,
    payloadFingerprint: computeAgentSessionPayloadFingerprint({
      method: 'agentSession.cancel',
      sessionId: session.sessionId,
      fields: {}
    })
  }
  try {
    const result = await chat.cancel(
      { callerKey: `trusted-local:bot:${session.sessionId}` },
      { envelope: mutation }
    )
    return result.ok
      ? { outcome: 'accepted' }
      : { outcome: 'refused', reason: 'agent_not_reachable' }
  } catch {
    return { outcome: 'unknown', reason: 'writer_failed' }
  }
}

export function endedChatTurnRow(
  items: readonly AgentJournalRenderItem[],
  turnId: string
): AgentJournalRenderItem | undefined {
  return items.findLast(
    (item) =>
      isRootAgentJournalItem(item) &&
      (readAgentJournalTurn(item.body)?.turnId === turnId || item.itemId === turnId)
  )
}
