import { describe, expect, it, vi } from 'vitest'
import { AcpStructuredSessionAdapter } from '../../../acp/session/acp-structured-session-adapter'
import { ClaudeControlRequestError } from '../../../claude/sdk-transport/claude-agent-sdk-control-requests'
import type { ClaudeSession } from '../../../claude/structured/claude-structured-session-state'
import { interruptClaudeTurnOnly } from '../../../claude/structured/turns/claude-structured-control-actions'
import { routeSupportsTurnInterrupt } from './structured-agent-session-acquisition-route'

describe('provider turn-only interruptTurn', () => {
  it('Claude calls query.interrupt() without cancelQueued or withdrawing queued sends', async () => {
    const interrupt = vi.fn(async () => ({ still_queued: ['queued-user-1'] }))
    const cancelAsyncMessage = vi.fn(async () => true)
    const dispatchWaiters = [{ clientMessageId: 'queued-user-1', dispatchSequence: 2 }]
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub supplies only the ClaudeSession fields interruptClaudeTurnOnly reads.
    const session = {
      fence: 2,
      capabilities: ['interrupt_cancel_queued_v1'],
      translator: {
        currentTurnId: 'claude-turn-1',
        commandTurnId: null,
        journalPrompts: { markTurnStopped: () => () => {} }
      },
      dispatchWaiters,
      connection: { interrupt, cancelAsyncMessage }
    } as unknown as ClaudeSession
    const sessions = new Map<string, ClaudeSession>([['chat-claude', session]])

    const ok = await interruptClaudeTurnOnly(
      { sessionId: 'chat-claude', turnId: 'claude-turn-1', fence: 2 },
      sessions,
      2_000
    )

    expect(ok).toEqual({ cancelled: true, turnId: 'claude-turn-1' })
    expect(interrupt).toHaveBeenCalledExactlyOnceWith({ timeoutMs: 2_000 })
    expect(cancelAsyncMessage).not.toHaveBeenCalled()
    expect(dispatchWaiters).toHaveLength(1)

    interrupt.mockRejectedValueOnce(new ClaudeControlRequestError('interrupt', 'not running'))
    const refused = await interruptClaudeTurnOnly(
      { sessionId: 'chat-claude', turnId: 'claude-turn-1', fence: 2 },
      sessions,
      2_000
    )
    expect(refused).toMatchObject({ cancelled: false })
  })

  it('ACP adapter does not advertise turn-only interruptTurn', () => {
    expect('interruptTurn' in AcpStructuredSessionAdapter.prototype).toBe(false)
    expect(routeSupportsTurnInterrupt(undefined, 'chat-agy', 'antigravity')).toBe(false)
  })
})
