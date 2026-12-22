import type { AgentJournalPlainStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnScope } from '../../../../shared/agent-session/journal/agent-session-journal-turn-scope'
import { CLAUDE_LOCAL_COMMAND_OUTPUT_FRAME_KIND } from '../../../../shared/native-chat/transcript/notices/native-chat-provider-frame-summary'
import {
  boundPayload,
  PROVIDER_FRAME_PAYLOAD_LIMITS,
  type JournalPayloadLimits
} from '../../agent-session-journal/item-lifecycle/journal-payload-bounds'
import { isProviderRecord } from '../../../provider-process/provider-json-record'
import { classifyProviderFrame } from './provider-frame-disposition'

export type UnhandledProviderFrameJournalItem = {
  body: AgentJournalPlainStatusItem
  turnScope?: AgentJournalTurnScope
  /** Failures/warnings/hook refusals bypass timeline row caps. */
  classification: 'timeline-substantive' | 'error-surface'
}

export type UnhandledProviderFrameJournalItemOptions = {
  /** Translator-only facts decide failure, e.g. whether the user stopped a Claude result. */
  reportsFailure?: boolean
}

function serializeProviderPayload(payload: unknown): string {
  try {
    const serialized = JSON.stringify(payload)
    return serialized === undefined ? String(payload) : serialized
  } catch (error) {
    return `[unserializable payload: ${error instanceof Error ? error.message : String(error)}]`
  }
}

/** Prefer specific human sentences, including one-level warning wrappers. */
const MESSAGE_KEYS = [
  'message',
  'text',
  'warning',
  'detail',
  'description',
  'reason',
  'error'
] as const

function directReadableMessage(payload: unknown): string | null {
  if (typeof payload === 'string') {
    return payload.trim() || null
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return null
  }
  const record = payload as Record<string, unknown>
  for (const key of MESSAGE_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim()
    }
  }
  return null
}

export function readableProviderFrameText(payload: unknown): string | null {
  const direct = directReadableMessage(payload)
  if (direct || typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return direct
  }
  const record = payload as Record<string, unknown>
  for (const key of MESSAGE_KEYS) {
    const nested = directReadableMessage(record[key])
    if (nested) {
      return nested
    }
  }
  return null
}

function hookText(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null
}

function hookFailureFrameText(
  provider: string,
  kind: string,
  payload: unknown,
  fallback: string | null
): string | null {
  if (!isProviderRecord(payload)) {
    return null
  }
  if (provider === 'claude' && kind === 'message:system:hook_response') {
    const name = hookText(payload.hook_name) ?? hookText(payload.hook_event)
    const code = payload.exit_code
    const exit =
      typeof code === 'number' && Number.isSafeInteger(code) && code !== 0
        ? ` (exit code ${code})`
        : ''
    const detail =
      hookText(payload.stderr) ?? hookText(payload.output) ?? hookText(payload.stdout) ?? fallback
    return `Claude${name ? ` ${name}` : ''} hook failed${exit}${detail ? `: ${detail}` : '.'}`
  }
  return null
}

/** Keep readable fallback text whole; clients render only frames carrying a sentence. */
export function unhandledProviderFrameJournalItem(
  provider: string,
  kind: string,
  payload: unknown,
  limits: JournalPayloadLimits = PROVIDER_FRAME_PAYLOAD_LIMITS,
  options: UnhandledProviderFrameJournalItemOptions = {}
): UnhandledProviderFrameJournalItem | null {
  const classification =
    options.reportsFailure === true
      ? 'error-surface'
      : classifyProviderFrame(provider, kind, payload)
  if (
    classification === 'stream-into-item' ||
    classification === 'status-chrome' ||
    classification === 'suppressed-benign'
  ) {
    return null
  }
  // Lead with the provider sentence; raw opcodes are unreadable protocol noise.
  const serialized = serializeProviderPayload(payload)
  const bounded = boundPayload(serialized, limits)
  const tone = classification === 'error-surface' ? 'error' : undefined
  let message = readableProviderFrameText(payload)
  if (classification === 'error-surface') {
    message = hookFailureFrameText(provider, kind, payload, message) ?? message
  }
  if (provider === 'claude' && kind === CLAUDE_LOCAL_COMMAND_OUTPUT_FRAME_KIND) {
    const content =
      typeof payload === 'object' && payload !== null && 'content' in payload
        ? payload.content
        : null
    message = typeof content === 'string' && content.trim() ? content.trim() : message
  }
  return {
    body: {
      kind: 'status',
      text: message || `${provider} · ${kind}`,
      ...(tone ? { tone } : {}),
      providerFrame: { provider, kind, payload: bounded }
    },
    classification: classification === 'error-surface' ? 'error-surface' : 'timeline-substantive'
  }
}
