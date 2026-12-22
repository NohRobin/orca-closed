import type { AgentJournalRenderItem } from './agent-session/journal/agent-session-journal-types'
import { readAgentMessageSource } from './agent-session/journal/agent-session-message-source'
import { personTypistOf } from './agent-session/journal/agent-journal-typed-by'
import { readTookOverNotice } from './native-chat/took-over-notice'
import type { NativeChatMessage } from './native-chat/native-chat-types'
import { readAutomationRunMessage } from './automations/automation-run-message'
import { readBotItemOwner } from './bots/bot-item-owner'

/** Who sent a user-role message: another agent (`from`), a bot automation's run (`automationRun`),
 *  or a person on a paired computer (`typist`, drawn only when not the viewer). */
export function nativeChatMessageSenderFields(
  body: AgentJournalRenderItem['body'],
  role: NativeChatMessage['role']
): Pick<
  NativeChatMessage,
  'from' | 'typist' | 'itemOwner' | 'orcaNotice' | 'tookOver' | 'automationRun' | 'restartContinuation'
> {
  if (body.kind !== 'message' || role !== 'user') {
    return {}
  }
  if (body.origin === 'restart-continuation') {
    return { restartContinuation: true }
  }
  // A malformed run draws as the message it always was.
  const automationRun =
    body.origin === 'automation-run' ? readAutomationRunMessage(body.automationRun) : undefined
  if (automationRun) {
    return { automationRun }
  }
  if (body.origin === 'bot-created' || body.origin === 'card-answer') {
    return { orcaNotice: body.origin }
  }
  if (body.origin === 'took-over') {
    const tookOver = readTookOverNotice(body.tookOver)
    return { orcaNotice: 'took-over', ...(tookOver ? { tookOver } : {}) }
  }
  const from = readAgentMessageSource(body.from)
  const typist = from ? undefined : personTypistOf(body.typedBy)
  const itemOwner = from ? undefined : (readBotItemOwner(body.itemOwner) ?? undefined)
  return {
    ...(from ? { from } : {}),
    ...(typist ? { typist } : {}),
    ...(itemOwner ? { itemOwner } : {})
  }
}
