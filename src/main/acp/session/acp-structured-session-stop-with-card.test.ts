import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  HOST_TEST_SESSION,
  hostTestOperationId
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { StructuredAgentSessionAdapterRouter } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-router'
import { StructuredAgentRegistry } from '../../native-chat/agent-session-wire/providers/structured-agent-registry'
import type { AgentMessageSource } from '../../../shared/agent-session/journal/agent-session-message-source'
import { agentJournalSubmissionKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import { projectStructuredAgentSessionMessages } from '../../../shared/agent-session/view/structured-agent-session-message-projection'
import { nativeChatRowsInDrawOrder } from '../../../shared/native-chat/transcript/turns/native-chat-turn-grouping'
import { nativeChatTurnMembership } from '../../../shared/native-chat/transcript/turns/native-chat-turn-membership'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { FakeAcpChild } from '../process/testing/acp-scripted-connection.test-fixture'
import { AcpScriptedAgent } from '../process/testing/acp-scripted-agent.test-support'
import { acpStructuredAgentDefinition } from './acp-structured-agent-definitions'
import { AcpStructuredSessionAdapter } from './acp-structured-session-adapter'

const MAIL: AgentMessageSource = {
  kind: 'agent',
  senders: [],
  orchestration: { message: 'mail-notice', mailbox: 'term_sender', dispatchId: null, messages: [] }
}
const PROMPT = 'session/prompt'
const CANCEL = 'session/cancel'
const SESSION = 'native-session'
const MAIL_TEXT = 'Follow the coordinator instructions.'
const disposals: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const dispose of disposals.splice(0)) {
    await dispose()
  }
})

async function openChat(options: { stopGraceMs?: number } = {}) {
  const base = acpLaunchSpecFor('opencode')!
  const spec = {
    ...base,
    account: { ...base.account, prepare: undefined },
    resumePreference: 'resume' as const
  }
  const modeOptions = [
    { value: 'default', name: 'Ask' },
    { value: 'accept-edits', name: 'Accept Edits' }
  ]
  const modeConfig = (currentValue: string) => [
    {
      id: 'mode',
      name: 'Mode',
      category: 'mode',
      type: 'select',
      currentValue,
      options: modeOptions
    }
  ]
  const agent = new AcpScriptedAgent()
  agent.on('initialize', (request) =>
    agent.reply(request, {
      protocolVersion: 1,
      agentCapabilities: { sessionCapabilities: { resume: {} } }
    })
  )
  const listedModels = {
    currentModelId: 'gemini-4-neon-high',
    availableModels: [{ modelId: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' }]
  }
  agent.on('session/new', (request) =>
    agent.reply(request, {
      sessionId: SESSION,
      models: listedModels,
      configOptions: modeConfig('default')
    })
  )
  agent.on('session/resume', (request) =>
    agent.reply(request, {
      sessionId: SESSION,
      models: listedModels,
      configOptions: modeConfig('default')
    })
  )
  agent.on('session/set_config_option', (request) => {
    const value =
      typeof request.params === 'object' &&
      request.params !== null &&
      'value' in request.params &&
      typeof request.params.value === 'string'
        ? request.params.value
        : 'default'
    agent.reply(request, { configOptions: modeConfig(value) })
  })
  const launch = async () => ({
    spec,
    command: spec.command,
    prefixArgs: [],
    args: [],
    cwd: tmpdir(),
    env: {},
    envToDelete: [],
    fullAccess: false,
    resume: null
  })
  let host: StructuredAgentSessionHost | undefined
  const adapter = new AcpStructuredSessionAdapter({
    spec,
    resolveLaunch: launch,
    readLaunch: () => launch(),
    dataDirectory: tmpdir(),
    readProcessStartTime: async () => 1,
    stopGraceMs: options.stopGraceMs ?? 4_000,
    connect: (input, connectOptions) => new FakeAcpChild(input, connectOptions, agent),
    onDispatchSettledLate: (settlement) => host?.settleLateDispatch(settlement),
    onEvent: (event) => host?.handleAdapterEvent(event)
  })
  const agents = new StructuredAgentRegistry([
    { definition: acpStructuredAgentDefinition(spec), adapter }
  ])
  const router = new StructuredAgentSessionAdapterRouter(agents, () => adapter.closeAll())
  const rig = await createQueuedMessageTestRig({
    attach: {
      provider: 'opencode',
      agent: 'opencode',
      providerHandle: undefined,
      accountHome: { kind: 'opencode', locator: { kind: 'unmanaged' } }
    },
    hostDeps: { agents, adapter: router }
  })
  host = rig.host
  disposals.push(async () => {
    await router.closeAll()
    await rig.dispose()
    agent.close()
  })
  const request = async (method: string, index = 0) => {
    const frames = () => agent.frames.filter((frame) => frame.method === method)
    await vi.waitFor(() => expect(frames(), JSON.stringify(agent.frames)).toHaveLength(index + 1))
    return frames()[index]!
  }
  const send = rig.send('Keep working.')
  expect(await send.result).toMatchObject({ ok: true })
  const first = await request(PROMPT)
  await eventually(async () => {
    expect(await rig.submission(send.id)).toMatchObject({ dispatchState: 'accepted' })
  })
  const say = (text: string) =>
    agent.notify('session/update', {
      sessionId: SESSION,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }
    })
  const toolCall = async (toolCallId: string) => {
    agent.notify('session/update', {
      sessionId: SESSION,
      update: { sessionUpdate: 'tool_call', toolCallId, title: 'Run ls', status: 'pending' }
    })
    await vi.waitFor(async () => {
      const history = await rig.host.history({ sessionId: HOST_TEST_SESSION, direction: 'tail' })
      expect(history.ok && history.page.items.some(({ body }) => body.kind === 'tool-call')).toBe(
        true
      )
    })
  }
  const endReply = () =>
    agent.notify('session/update', {
      sessionId: SESSION,
      update: { sessionUpdate: 'usage_update', used: 1, size: 2 }
    })
  const finish = async (stopReason: 'end_turn' | 'cancelled' = 'end_turn') => {
    agent.reply(first, { stopReason })
    say('The reply in flight.')
    endReply()
    say('The next reply.')
    await eventually(async () => {
      const history = await rig.host.history({ sessionId: HOST_TEST_SESSION, direction: 'tail' })
      expect(history).toMatchObject({
        ok: true,
        page: {
          items: expect.arrayContaining([
            expect.objectContaining({
              body: expect.objectContaining({
                kind: 'turn',
                userItemId: agentJournalSubmissionKey(send.id),
                state: stopReason === 'end_turn' ? 'completed' : 'interrupted'
              })
            })
          ])
        }
      })
    })
  }
  const mail = async (text = MAIL_TEXT) => {
    const result = await rig.send(text, 'queue-if-active', { internal: true, from: MAIL }).result
    if (!result.ok || !('queued' in result.value)) {
      throw new Error(`Expected a mail card: ${JSON.stringify(result)}`)
    }
    return result.value.queued.messageId
  }
  const submissions = async (draft: string) => {
    await rig.host.history({ sessionId: HOST_TEST_SESSION, direction: 'tail' })
    const journal = rig.host.collaboratorsForTests().sessions.get(HOST_TEST_SESSION)!.journal
    return (await journal.reads.input({ kind: 'linked-to', messageId: draft })).submissions
  }
  const methods = () =>
    agent.frames
      .map(({ method }) => method)
      .filter((method) => method === PROMPT || method === CANCEL)
  const ask = (id: number) =>
    agent.request(id, 'session/request_permission', {
      sessionId: SESSION,
      toolCall: { toolCallId: `call-${id}`, title: 'Run ls' },
      options: [
        { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
        { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
      ]
    })
  const askQuestion = (id: number | string, extra: Record<string, unknown> = {}) =>
    agent.request(id, 'elicitation/create', {
      sessionId: SESSION,
      mode: 'form',
      message: 'The agent has a question.',
      requestedSchema: {
        type: 'object',
        properties: {
          color: {
            type: 'string',
            title: 'Color',
            oneOf: [
              { const: 'blue', title: 'Blue' },
              { const: 'green', title: 'Green' }
            ]
          }
        },
        required: ['color']
      },
      ...extra
    })
  const pendingCard = (kind: 'approval' | 'question' = 'approval') =>
    vi.waitFor(async () => {
      const history = await rig.host.history({ sessionId: HOST_TEST_SESSION, direction: 'tail' })
      const card = history.ok
        ? history.page.items.find(
            ({ body }) => body.kind === kind && body.resolution.state === 'pending'
          )
        : undefined
      expect(card).toBeDefined()
      return card!
    })
  const answerCard = async (kind: 'approval' | 'question' = 'approval') => {
    const { itemId, revision } = await pendingCard(kind)
    const optionId = kind === 'question' ? 'o1' : 'allow'
    const fields = { itemId, expectedRevision: revision, optionId }
    const answer = await rig.host.respondToPrompt(QUEUED_RIG_CALLER, {
      envelope: rig.envelope(fields, `agentSession.respondTo:${kind}`, hostTestOperationId()),
      kind,
      ...fields
    })
    expect(answer).toMatchObject({ ok: true })
  }
  /** The chat's text as a client draws it from the saved journal, with unread steers marked and
   *  steers a Stop cut off. Rows with no text, such as a tool call's, are left out. */
  const drawn = async () => {
    const history = await rig.host.history({ sessionId: HOST_TEST_SESSION, direction: 'tail' })
    if (!history.ok) {
      throw new Error('history read failed')
    }
    const { items, submissions } = history.page
    const messages = projectStructuredAgentSessionMessages(items, [], submissions).filter(
      ({ role }) => role === 'user' || role === 'assistant'
    )
    const { drawOrder } = nativeChatTurnMembership(messages, { items, submissions })
    return nativeChatRowsInDrawOrder(messages, drawOrder)
      .map(
        ({ blocks, unreadSteer, notAnswered }) =>
          blocks.map((block) => (block.type === 'text' ? block.text : '')).join('') +
          (unreadSteer ? ' (unread)' : '') +
          (notAnswered ? ` (not answered: ${notAnswered})` : '')
      )
      .filter((text) => text !== '')
  }
  return {
    rig,
    agent,
    adapter,
    first,
    firstSend: send.id,
    request,
    say,
    toolCall,
    endReply,
    finish,
    mail,
    submissions,
    methods,
    drawn,
    ask,
    askQuestion,
    pendingCard,
    answerCard
  }
}

describe('ACP Stop with a card open', () => {
  it('records that the turn ended for a card its Stop withdrew', async () => {
    const chat = await openChat()
    const asked = chat.ask(1)
    const { itemId } = await chat.pendingCard()
    const stop = chat.rig.stop()
    expect(await asked).toMatchObject({ result: { outcome: { outcome: 'cancelled' } } })
    await chat.request(CANCEL)
    chat.agent.reply(chat.first, { stopReason: 'cancelled' })
    expect(await stop).toMatchObject({ ok: true })
    const history = await chat.rig.host.history({
      sessionId: HOST_TEST_SESSION,
      direction: 'tail'
    })
    const card = history.ok ? history.page.items.find((item) => item.itemId === itemId) : null
    expect(card?.body).toMatchObject({
      resolution: { state: 'cancelled', resolvedBy: null, cancelCause: 'turnEnded' }
    })
  })
})
