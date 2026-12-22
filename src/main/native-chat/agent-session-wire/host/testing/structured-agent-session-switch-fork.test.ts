import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalItemIdentity } from '../../../../../shared/agent-session/journal/agent-session-journal-identity'
import {
  agentJournalItemKey,
  parseAgentJournalItemKey
} from '../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { resolveStructuredAgentSessionForkIntent } from '../../acquisition/structured-agent-session-fork-intent'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER,
  type QueuedMessageTestRig
} from './structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_NOW,
  HOST_TEST_SESSION as SESSION,
  hostTestAttachParams,
  hostTestOperationId
} from './structured-agent-session-host-test-data.test-fixture'

const gate = vi.hoisted(() => ({ released: true }))
vi.mock(
  '../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({ isAgentSessionProviderSwitchReleased: () => gate.released })
)

const claudeHome = { variable: 'CLAUDE_CONFIG_DIR', path: '/private-fixture/claude' } as const
const openCodeHome = { kind: 'opencode', locator: { kind: 'unmanaged' } } as const

let rig: QueuedMessageTestRig | undefined
afterEach(async () => {
  gate.released = true
  vi.restoreAllMocks()
  await rig?.dispose()
  rig = undefined
})

async function createRig(
  overrides: Parameters<typeof createQueuedMessageTestRig>[0] = {}
): Promise<QueuedMessageTestRig> {
  const { hostDeps, ...rest } = overrides
  rig = await createQueuedMessageTestRig({
    agent: 'claude',
    restartable: true,
    ...rest,
    hostDeps: {
      isProviderSwitchReleased: () => gate.released,
      resolveSwitchAccountHome: async (agent) => (agent === 'opencode' ? openCodeHome : claudeHome),
      resolveWorkspacePath: async () => '/tmp',
      ...hostDeps
    }
  })
  return rig
}

function headNativeId(current: QueuedMessageTestRig): string {
  return current.store.requireWritableRecord(SESSION).providerHandleChain.at(-1)!.handle.nativeId
}

async function appendReply<Reply extends AgentJournalItemIdentity>(
  current: QueuedMessageTestRig,
  reply: Reply,
  text: string
): Promise<Reply> {
  current
    .providerEvents()
    .appendItem(
      reply,
      { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text }] },
      { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
    )
  await current.host.flushStreamedEvents(SESSION)
  return reply
}

function opencodeReply(current: QueuedMessageTestRig, turnId: string, text: string) {
  const reply = {
    provider: 'legacy',
    agent: 'opencode',
    sessionId: headNativeId(current),
    recordId: turnId
  } as const
  return appendReply(current, reply, text)
}

function claudeReply(current: QueuedMessageTestRig, turnId: string, text: string) {
  const reply = { provider: 'claude', sessionId: headNativeId(current), uuid: turnId } as const
  return appendReply(current, reply, text)
}

function forkIntent(current: QueuedMessageTestRig, sessionId: string, throughItemId: string) {
  const record = current.store.requireWritableRecord(SESSION)
  return resolveStructuredAgentSessionForkIntent({
    host: current.host,
    agent: record.provider,
    location: record.location,
    forkFrom: { sessionId, throughItemId },
    envelope: { sessionId: randomUUID(), clientOperationId: hostTestOperationId() }
  })
}

async function openFork(
  current: QueuedMessageTestRig,
  intent: Awaited<ReturnType<typeof forkIntent>>
): Promise<string> {
  const attach = hostTestAttachParams(null, { providerHandle: undefined, ...intent })
  expect(await current.host.attach(QUEUED_RIG_CALLER, attach)).toMatchObject({ ok: true })
  return JSON.stringify(
    await current.host.history({ sessionId: intent.envelope.sessionId, direction: 'tail' })
  )
}

/** Claude, OpenCode on thread A, then Claude again. A native copy succeeds unless it is OpenCode's and
 *  the reply is not in the thread it forks. */
async function switchedBackToClaude() {
  let now = HOST_TEST_NOW
  const copied: string[] = []
  const current = await createRig({
    // Each switch names its fresh thread after the switch time.
    now: () => now,
    wrapAdapter: (adapter) => ({
      ...adapter,
      copyConversation: async ({ checkpoint, providerSessionId }) => {
        const reply = parseAgentJournalItemKey(checkpoint?.selectedItemId ?? '')
        if (reply?.provider === 'legacy' && reply.sessionId !== providerSessionId) {
          throw new Error('OpenCode cannot find this reply in its thread')
        }
        copied.push(checkpoint?.selectedItemId ?? '')
        return { sessionId: 'fixture-native-fork' }
      }
    })
  })
  const turn = async <Reply>(
    agent: 'claude' | 'opencode' | null,
    turnId: string,
    reply: () => Promise<Reply>
  ) => {
    const sent = await current.workingSend(agent ? { targetSelection: { agent } } : undefined)
    const appended = await reply()
    await current.settleAccepted(sent, turnId)
    now += 1
    return appended
  }
  const claudeA = await turn(null, 'first', () => claudeReply(current, 'first', 'CLAUDE_A_REPLY'))
  const threadA = await turn('opencode', 'second', () =>
    opencodeReply(current, 'second', 'THREAD_A_REPLY')
  )
  await turn('claude', 'third', () => claudeReply(current, 'third', 'CLAUDE_B_REPLY'))
  return { current, copied, claudeA, threadA, turn }
}

/** Claude, OpenCode on thread A, Claude, then OpenCode on thread B. */
async function switchedBackToOpenCode() {
  const switched = await switchedBackToClaude()
  const { current } = switched
  const threadB = await switched.turn('opencode', 'fourth', () =>
    opencodeReply(current, 'fourth', 'THREAD_B_REPLY')
  )
  return { ...switched, threadB }
}

describe('forking a reply across an in-chat provider switch', () => {
  it('copies a reply from the earlier OpenCode thread after switching away and back', async () => {
    const { current, threadA, threadB } = await switchedBackToOpenCode()
    expect(threadA.sessionId).not.toBe(threadB.sessionId)

    const copiedOld = await forkIntent(current, SESSION, agentJournalItemKey(threadA))
    expect(copiedOld.adopt).toBeUndefined()
    const child = await openFork(current, copiedOld)
    expect(child).toContain('THREAD_A_REPLY')
    expect(child).not.toContain('CLAUDE_B_REPLY')
    expect(child).not.toContain('THREAD_B_REPLY')
  })

  it('copies an inherited earlier-thread reply from a portable child', async () => {
    const { current, threadA } = await switchedBackToOpenCode()
    const child = await forkIntent(current, SESSION, agentJournalItemKey(threadA))
    await openFork(current, child)

    const grandchild = await forkIntent(
      current,
      child.envelope.sessionId,
      agentJournalItemKey(threadA)
    )
    expect(grandchild.adopt).toBeUndefined()
    expect(await openFork(current, grandchild)).toContain('THREAD_A_REPLY')
  })

  it('copies a reply from the earlier Claude session natively after switching away and back', async () => {
    const { current, copied, claudeA } = await switchedBackToClaude()
    expect(current.store.requireWritableRecord(SESSION).provider).toBe('claude')
    expect(headNativeId(current)).not.toBe(claudeA.sessionId)

    const copiedA = await forkIntent(current, SESSION, agentJournalItemKey(claudeA))
    expect(copiedA.adopt?.providerHandle.nativeId).toBe('fixture-native-fork')
    expect(copied).toEqual([agentJournalItemKey(claudeA)])
  })
})
