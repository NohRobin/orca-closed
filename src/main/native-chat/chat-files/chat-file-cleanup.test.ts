import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  agentSessionContextSnapshotRoot,
  writeAgentSessionContextSnapshot
} from '../conversation-context/agent-session-context-snapshots'
import { createChatFileCleanup, type ChatFileCleanupRecord } from './chat-file-cleanup'

const tempRoots: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(dir)
  return dir
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn()
}

function makeRecord(
  sessionId: string,
  provider = 'claude',
  leaseOverrides: Partial<ChatFileCleanupRecord['lease']> = {}
): ChatFileCleanupRecord {
  return {
    sessionId,
    provider,
    lease: {
      sessionId,
      runtimeKind: 'native',
      runtimeFence: 1,
      handoffStage: null,
      provenHandleLinkId: null,
      ownerProcess: null,
      reservedSpawnToken: null,
      leaseDeadlineAt: 0,
      lastRenewedAt: 0,
      handoffOperationId: null,
      claimKeyId: 'test-claim',
      claimStatus: 'released',
      unreconciled: false,
      deathEvidence: null,
      ...leaseOverrides
    }
  }
}

describe('chat-file-cleanup', () => {
  it('caps persistent strip failures per entry and rotates so later dirty records are not starved', async () => {
    const stateDir = makeTempDir('orca-cleanup-starve-')
    const failingRecords = Array.from({ length: 35 }, (_, i) => makeRecord(`fail-${i}`))
    const okRecord = makeRecord('ok-after-fails')
    const allRecords = [...failingRecords, okRecord]
    const strippedIds: string[] = []
    const rotatingCleanup = createChatFileCleanup({
      stateDirectory: stateDir,
      listHeldSessionIds: () => allRecords.map((r) => r.sessionId),
      listRecords: () => allRecords,
      getRecord: (id) => allRecords.find((r) => r.sessionId === id),
      hasLiveChild: () => false,
      serialize: (_id, task) => task(),
      deleteSessionCheckpoints: vi.fn(async () => undefined),
      logger: silentLogger,
      entries: [
        {
          name: 'custom-strip',
          stripAtRest: async (r) => {
            if (r.sessionId.startsWith('fail-')) {
              throw new Error('EACCES')
            }
            strippedIds.push(r.sessionId)
            return true
          },
          removeForChat: async () => undefined
        },
        {
          name: 'noop-other-strip',
          appliesToStrip: () => false,
          stripAtRest: async () => false,
          removeForChat: async () => undefined
        }
      ]
    })
    const pass1 = await rotatingCleanup.sweep()
    expect(pass1.failed).toBe(32)
    const pass2 = await rotatingCleanup.sweep()
    expect(pass2.stripped).toBe(1)
    expect(strippedIds).toEqual(['ok-after-fails'])
  })

  it('invalidates an in-flight hand-off snapshot writer when the chat is forgotten', async () => {
    const stateDir = makeTempDir('orca-cleanup-handoff-race-')
    tempRoots.push(agentSessionContextSnapshotRoot(stateDir))
    const record = makeRecord('chat-race')
    const cleanup = createChatFileCleanup({
      stateDirectory: stateDir,
      listHeldSessionIds: () => [],
      listRecords: () => [],
      getRecord: () => undefined,
      hasLiveChild: () => false,
      serialize: (_id, task) => task(),
      deleteSessionCheckpoints: vi.fn(async () => undefined),
      logger: silentLogger
    })

    const filePath = await writeAgentSessionContextSnapshot(
      stateDir,
      record.sessionId,
      '# Snapshot\n'
    )
    expect(existsSync(filePath)).toBe(true)
    await cleanup.chatForgotten(record)
    expect(existsSync(filePath)).toBe(false)
  })
})
