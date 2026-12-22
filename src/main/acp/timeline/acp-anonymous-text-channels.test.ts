import { describe, expect, it } from 'vitest'
import type { AcpDialect } from '../acp-dialects/acp-dialect'
import { OPENCODE_REACTIVE_ACP_DIALECT } from '../acp-dialects/opencode-dialect'
import { AcpHistoryJournalOverlay } from '../history/acp-history-journal-overlay'
import { createProviderTimelineAssembler } from '../../native-chat/agent-session-timeline/provider-timeline-assembler'
import type { ProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-event'
import { AcpTimelineTranslator } from './acp-timeline-translator'

function runUpdates(
  updates: readonly Record<string, unknown>[],
  options: {
    numbersMessages?: boolean
    dialect?: AcpDialect
    requestAfterIndex?: { index: number; toolCallId: string }
  } = {}
) {
  const overlay = new AcpHistoryJournalOverlay()
  const translator = new AcpTimelineTranslator({
    sessionId: 'sess-1',
    dialect: options.dialect ?? OPENCODE_REACTIVE_ACP_DIALECT,
    ...(options.numbersMessages ? { numbersMessages: true } : {})
  })
  const assembler = createProviderTimelineAssembler({
    sink: overlay.sink,
    sessionId: 'chat-1',
    agent: 'opencode',
    generation: 'gen-1',
    namespace: 'sess-1',
    schedule: () => () => {}
  })
  const apply = (events: readonly ProviderTimelineEvent[]) => {
    for (const event of events) {
      const result = assembler.apply(event)
      expect(result.admission.accepted).toBe(true)
      expect(result.dropped).toBeUndefined()
    }
  }
  apply(translator.openPrompt('prompt-1', 1).events)
  updates.forEach((update, index) => {
    apply(translator.notification('session/update', { sessionId: 'sess-1', update }, index + 2))
    if (options.requestAfterIndex?.index === index) {
      const req = translator.request(
        'session/request_permission',
        {
          sessionId: 'sess-1',
          toolCall: {
            toolCallId: options.requestAfterIndex.toolCallId,
            title: 'Run subagent command'
          },
          options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
        },
        1
      )
      apply(req.events)
      const opened = req.events.find((event) => event.type === 'request.open')
      if (opened?.type === 'request.open') {
        apply([{ type: 'request.withdrawn', request: opened.request }])
      }
    }
  })
  apply(translator.promptResult('prompt-1', { stopReason: 'end_turn' }, updates.length + 2))
  assembler.dispose()
  return {
    translator,
    items: overlay.created(),
    messages: overlay.created().flatMap((item) => {
      if (item.body.kind !== 'message' || item.body.role === 'system') {
        return []
      }
      const text = item.body.blocks
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('')
      return [{ role: item.body.role, text }]
    })
  }
}

const message = (text: string) => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text }
})
const thought = (text: string) => ({
  sessionUpdate: 'agent_thought_chunk',
  content: { type: 'text', text }
})

describe('ACP anonymous text channel transitions', () => {
  it('starts a new message on each channel switch instead of concatenating', () => {
    expect(
      runUpdates([message('A1'), thought('R1'), message('A2'), thought('R2')]).messages
    ).toEqual([
      { role: 'assistant', text: 'A1' },
      { role: 'reasoning', text: 'R1' },
      { role: 'assistant', text: 'A2' },
      { role: 'reasoning', text: 'R2' }
    ])
  })

  it('coalesces consecutive chunks on the same channel', () => {
    expect(runUpdates([message('Hello '), message('world.')]).messages).toEqual([
      { role: 'assistant', text: 'Hello world.' }
    ])
  })

  it.each([false, true])(
    'still splits parent replies around normal parent tool calls (numbersMessages=%s)',
    (numbersMessages) => {
      const result = runUpdates(
        [
          message('Before call.'),
          {
            sessionUpdate: 'tool_call',
            toolCallId: 'call_parent_1',
            name: 'read_file',
            kind: 'read',
            status: 'in_progress',
            title: 'read_file README.md'
          },
          {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'call_parent_1',
            status: 'completed'
          },
          message('After call.')
        ],
        { numbersMessages }
      )

      expect(result.messages).toEqual([
        { role: 'assistant', text: 'Before call.' },
        { role: 'assistant', text: 'After call.' }
      ])
    }
  )
})
