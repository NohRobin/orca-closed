import type { AgentHookSource } from './transport/agent-hook-relay'
import { isKnownHarnessInjectedUserTurnText } from '../agent-session/journal/harness-injected-user-turns'
import type { ToolSnapshot } from './listener-event'
import type { ExtractedPromptText } from './prompt-fields'
import { extractClaudeToolFields } from './providers/claude/claude-tool-fields'
import { extractOpenCodeToolFields } from './providers/opencode-family/opencode-family-tool-fields'

/** Share provider boundaries with observation stamping; avoid a second event-name list. */
export function isNewTurnEvent(source: AgentHookSource, eventName: unknown): boolean {
  // Why: exhaustive switch so a new AgentHookSource fails typecheck here instead of falling through to false.
  switch (source) {
    case 'claude':
      // SessionStart is idle but must clear previous-session tool/prompt caches (STA-3386).
      return eventName === 'SessionStart' || eventName === 'UserPromptSubmit'
    case 'opencode':
    case 'opencode2':
      return eventName === 'SessionStart'
  }
}

/** Only main-agent turn-end events count; reminders/session events/enrichment merely restate them. */
export function isTurnEndEvent(source: AgentHookSource, eventName: unknown): boolean {
  // Why: exhaustive switch so a new AgentHookSource fails typecheck here instead of falling through to false.
  switch (source) {
    case 'claude':
      return eventName === 'Stop' || eventName === 'StopFailure'
    case 'opencode':
    case 'opencode2':
      // Why: their done events are status snapshots or milestones that can repeat within one turn.
      return false
  }
}

export function hasExplicitUserPrompt(
  source: AgentHookSource,
  eventName: unknown,
  extractedPrompt: ExtractedPromptText
): boolean {
  if (extractedPrompt.source === 'role_user_text') {
    return (source === 'opencode' || source === 'opencode2') && eventName === 'MessagePart'
  }
  if (extractedPrompt.text.length === 0) {
    return false
  }
  // Known harness tags confer no user-submit telemetry/stickiness; preserve real unknown-tag prompts.
  if (isKnownHarnessInjectedUserTurnText(extractedPrompt.text)) {
    return false
  }
  // message may be status/permission text; it cannot prove submission.
  if (extractedPrompt.source === 'message') {
    return false
  }
  return isNewTurnEvent(source, eventName)
}

export function extractToolFields(
  source: AgentHookSource,
  eventName: unknown,
  hookPayload: Record<string, unknown>
): ToolSnapshot {
  // Why: exhaustive switch so a new AgentHookSource fails typecheck here instead of silently routing through OpenCode's extractor.
  switch (source) {
    case 'claude':
      return extractClaudeToolFields(eventName, hookPayload)
    case 'opencode':
    case 'opencode2':
      return extractOpenCodeToolFields(eventName, hookPayload)
  }
}
