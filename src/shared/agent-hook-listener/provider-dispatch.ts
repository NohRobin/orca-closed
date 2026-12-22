import type { AgentMainAgentStatus } from '../agent-status/lifecycle/main-agent-status'
import type { ParsedAgentStatusPayload } from '../agent-status/contracts/agent-status-types'
import type { AgentHookSource } from './transport/agent-hook-relay'
import { readHostTurnSignals } from './state/agent-hook-turn-end-timing'
import type { AgentHookEventPayload } from './listener-event'
import { readFirstString } from './interactive-tool'
import type { HookListenerState } from './listener-state'
import type { ExtractedPromptText } from './prompt-fields'
import { normalizeClaudeEvent } from './providers/claude/claude-events'
import { normalizeOpenCodeFamilyEvent } from './providers/opencode-family/opencode-family-events'

export type ProviderDispatchResult = {
  payload: ParsedAgentStatusPayload | null
  promptInteractionKey?: string
  eventName: unknown
  hostTurnSignals: Pick<AgentHookEventPayload, 'stopHookActive' | 'nativeTurnKey'>
  /** Full reply text this hook carried, outside the cached tool snapshot; refreshes carry none. */
  replyCandidate: string | undefined
}

/** Exhaustive provider routing with provider-specific transcript locality and attribution. */
export function normalizeProviderEvent(input: {
  state: HookListenerState
  source: AgentHookSource
  eventName: unknown
  promptText: string
  paneKey: string
  hookPayload: Record<string, unknown>
  extractedPrompt: ExtractedPromptText
  previousOpenCodeMainAgent?: AgentMainAgentStatus
  /** A new Claude prompt_id opened the turn on this event. */
  opensTurn?: boolean
}): ProviderDispatchResult {
  const { state, source, promptText, paneKey, hookPayload, extractedPrompt, eventName } = input
  let promptInteractionKey: string | undefined
  let payload: ParsedAgentStatusPayload | null
  state.eventReplyCandidate = undefined

  switch (source) {
    case 'claude':
      payload = normalizeClaudeEvent(
        state,
        eventName,
        promptText,
        paneKey,
        hookPayload,
        input.opensTurn
      )
      break
    case 'opencode':
    case 'opencode2': {
      if (extractedPrompt.source === 'role_user_text') {
        const messageId = readFirstString(hookPayload, ['messageID', 'messageId', 'message_id'])
        const prefix = `${source}-message`
        promptInteractionKey = messageId ? `${prefix}-${messageId}` : undefined
      }
      payload = normalizeOpenCodeFamilyEvent(
        source,
        state,
        eventName,
        promptText,
        paneKey,
        hookPayload,
        input.previousOpenCodeMainAgent
      )
      break
    }
  }
  const replyCandidate = state.eventReplyCandidate
  state.eventReplyCandidate = undefined

  return {
    payload,
    promptInteractionKey,
    eventName,
    hostTurnSignals: readHostTurnSignals(source, hookPayload),
    replyCandidate
  }
}
