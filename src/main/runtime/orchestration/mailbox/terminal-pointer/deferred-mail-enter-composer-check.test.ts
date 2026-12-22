import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createBoundRun,
  createDatabase,
  createRuntime,
  insertDirectRunMessage,
  pointerCount,
  PTY_ID,
  temporaryDirectories,
  TERMINAL_HANDLE
} from './orchestration-mailbox-notification-test-harness'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => tmpdir()), isPackaged: false },
  BrowserWindow: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  webContents: { fromId: vi.fn(() => null) }
}))

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

const RULE = '─'.repeat(60)

function claudeComposer(text = '', title = '✳ Claude Code'): string {
  const first = text ? `❯ ${text}` : '❯ '
  return `\x1b[H\x1b[2J\x1b]0;${title}\x07\x1b[21;1H${RULE}\r\n${first}\r\n${RULE}\x1b[22;${first.length + 1}H`
}

function enterCount(write: ReturnType<typeof vi.fn>): number {
  return write.mock.calls.filter(([, payload]) => payload === '\r').length
}

describe('Deferred mail Enter composer ownership verification (STA-23136)', () => {
  it('never submits a paused user draft on Claude neutral-live deferred Enter resume', async () => {
    vi.useFakeTimers()
    const db = createDatabase('orca-deferred-draft-claude-')
    const { runtime, write } = await createRuntime(db, {
      launchAgent: 'claude',
      foregroundProcess: 'claude',
      size: { cols: 120, rows: 40 }
    })
    const paint = (text = '') => claudeComposer(text)
    try {
      await runtime.listTerminals()
      let seq = 1
      runtime.onPtyData(PTY_ID, paint(), seq)
      await runtime.serializeMainTerminalBuffer(PTY_ID)
      await vi.advanceTimersByTimeAsync(4_000)

      const run = createBoundRun(db, 'Deferred claude user draft')
      const message = insertDirectRunMessage(db, run.id, 'Hold over user draft')
      runtime.deliverPendingMessagesForHandle(TERMINAL_HANDLE)
      await vi.advanceTimersByTimeAsync(100)

      expect(pointerCount(write)).toBe(1)
      expect(enterCount(write)).toBe(0)

      const pty = runtime['ptysById'].get(PTY_ID)!
      pty.lastAgentStatus = null
      pty.lastAgentStatusObservedLive = true
      await vi.advanceTimersByTimeAsync(1_000)
      expect(enterCount(write)).toBe(0)

      runtime.terminalRunFacts.recordInput(PTY_ID, 'driving', 'user draft words')
      runtime.onPtyData(PTY_ID, paint('user draft words'), ++seq)
      await runtime.serializeMainTerminalBuffer(PTY_ID)
      await vi.advanceTimersByTimeAsync(2_000)
      pty.lastAgentStatus = 'idle'
      await vi.advanceTimersByTimeAsync(10_000)

      expect(pointerCount(write)).toBe(1)
      expect(enterCount(write)).toBe(0)
      expect(db.getMessageById(message.id)).toMatchObject({
        delivered_at: null,
        pointer_enter_pending: 0
      })
      expect(runtime.readTerminalMailHold(`run:${run.id}`)).toEqual({ kind: 'draft' })
    } finally {
      db.close()
    }
  })
})
