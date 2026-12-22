import { expect, it, vi } from 'vitest'
import type { AgentPhase } from '../../../../shared/agent-status/lifecycle/agent-transitions'
import type {
  AutomaticSwitchTerminalAdapter,
  AutomaticSwitchTerminalPane
} from '../../../providers/accounts/automatic-switch-adapter'
import {
  EMPTY_TAIL_LINE_RING,
  EMPTY_TRANSCRIPT_LINE_RING
} from '../../terminal/output/tail/terminal-line-ring'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import { AutomaticPaneMover } from './automatic-pane-move'
import {
  createClaudeAutomaticTerminalAdapter,
  type AutomaticTerminalRuntime
} from './automatic-terminal-adapters'

function makePty(ptyId: string): RuntimePtyWorktreeRecord {
  return {
    ptyId,
    incarnationId: null,
    worktreeId: 'wt-1',
    connectionId: null,
    runtimeSessionOwned: false,
    isWsl: null,
    wslDistro: null,
    launchConfig: null,
    launchToken: null,
    launchIncarnationId: null,
    launchAgent: null,
    launchCommandAgent: null,
    agentSessionOwners: [],
    foregroundAgent: null,
    connected: true,
    disconnectedAt: null,
    lastExitCode: null,
    lastExitCause: null,
    lastAgentStatus: null,
    lastAgentStatusObservedLive: false,
    lastAgentStatusStartedAtEpochMs: null,
    lastAgentStatusRichInvalidatedAtEpochMs: null,
    lastOscTitle: null,
    lastOscTitleAt: null,
    lastOscTitleEpochMs: null,
    managementTitle: null,
    managementTitleAt: null,
    controllerTitle: null,
    title: null,
    titleUpdatedAt: null,
    lastOutputAt: null,
    tailBuffer: EMPTY_TAIL_LINE_RING,
    tailTranscriptBuffer: EMPTY_TRANSCRIPT_LINE_RING,
    tailTranscriptChars: 0,
    tailPartialLine: '',
    tailPendingAnsi: '',
    tailRedrawCursor: null,
    tailTruncated: false,
    tailLinesTotal: 0,
    tailPreview: '',
    waitBlockedAt: null
  }
}

function makePane(
  ptyId: string,
  paneKey: string,
  sessionId: string | null,
  extra?: Partial<AutomaticSwitchTerminalPane>
): AutomaticSwitchTerminalPane {
  return {
    agent: 'claude',
    pty: makePty(ptyId),
    paneKey,
    session: sessionId ? { key: 'session_id', id: sessionId } : null,
    ...extra
  }
}

it('moves idle panes off the spent account, skips busy/unknown/shared/cannotFollow, and re-checks idle in beforeStop', async () => {
  let hostAccount: string | null = 'acct-b'
  const phases = new Map<string, AgentPhase>([
    ['t1:l1', 'rest'],
    ['t2:l2', 'done'],
    ['t3:l3', 'working'],
    ['t4:l4', 'needs-you'],
    ['t5:l5', 'rest'],
    ['t6:l6', 'rest'],
    ['t7:l7', 'rest'],
    ['t8:l8', 'rest'],
    ['t9:l9', 'rest']
  ])
  const accounts = new Map<string, string | null | undefined>([
    ['p1', 'acct-a'],
    ['p2', 'acct-a'],
    ['p3', 'acct-a'],
    ['p4', 'acct-a'],
    ['p5', undefined],
    ['p6', 'acct-a'],
    ['p7', 'acct-a'],
    ['p8', 'acct-a'],
    ['p9', 'acct-a']
  ])
  const panes = [
    makePane('p1', 't1:l1', 's1'),
    makePane('p2', 't2:l2', 's2'),
    makePane('p3', 't3:l3', 's3'),
    makePane('p4', 't4:l4', 's4'),
    makePane('p5', 't5:l5', 's5'),
    makePane('p6', 't6:l6', 'shared'),
    makePane('p7', 't7:l7', 'shared'),
    makePane('p8', 't8:l8', 's8', { cannotFollow: true }),
    makePane('p9', 't9:l9', 's9')
  ]
  const restarted: string[] = []
  const noted = new Map<string, string | null | undefined>()
  const adapter: AutomaticSwitchTerminalAdapter = {
    agents: ['claude'],
    resumes: true,
    hostAccount: () => hostAccount,
    panes: async () => panes,
    paneAccount: (pane) => accounts.get(pane.pty.ptyId),
    noteRestarted: (ptyId, acct) => {
      noted.set(ptyId, acct)
      accounts.set(ptyId, acct)
    }
  }
  const mover = new AutomaticPaneMover({
    isSwitchingEnabled: () => true,
    phaseOf: (key) => phases.get(key) ?? 'rest',
    restartRefusalBeforeStop: () => null,
    restartAgentPaneInPlace: async (ptyId, _session, stillCurrent, beforeStop) => {
      if (ptyId === 'p9') {
        phases.set('t9:l9', 'working')
      }
      if (!(await stillCurrent()) || !beforeStop(makePty(ptyId))) {
        return { ok: false, reason: 'busy' }
      }
      restarted.push(ptyId)
      return { ok: true, ptyId: `${ptyId}-next` }
    }
  })

  await Promise.all(panes.map((pane) => mover.movePane('claude', adapter, pane)))
  expect(restarted).toEqual(['p1', 'p2'])
  expect(noted.get('p1-next')).toBe('acct-b')
  expect(noted.get('p2-next')).toBe('acct-b')

  hostAccount = 'acct-c'
  panes.splice(0, 2, makePane('p1-next', 't1:l1', 's1'), makePane('p2-next', 't2:l2', 's2'))
  const beforeSecond = restarted.length
  await Promise.all(panes.slice(0, 2).map((pane) => mover.movePane('claude', adapter, pane)))
  expect(restarted.slice(beforeSecond)).toEqual(['p1-next', 'p2-next'])
  expect(noted.get('p1-next-next')).toBe('acct-c')
  expect(noted.get('p2-next-next')).toBe('acct-c')
})

it('moves a pane independently onto the latest host account without moving untouched siblings', async () => {
  let hostAccount: string | null = 'acct-b'
  const accounts = new Map<string, string | null | undefined>([
    ['p1', 'acct-a'],
    ['p2', 'acct-a'],
    ['p-other', 'acct-d']
  ])
  const panes = [
    makePane('p1', 't1:l1', 's1'),
    makePane('p2', 't2:l2', 's2'),
    makePane('p-other', 't3:l3', 's3')
  ]
  const adapter: AutomaticSwitchTerminalAdapter = {
    agents: ['claude'],
    resumes: true,
    hostAccount: () => hostAccount,
    panes: async () => panes,
    paneAccount: (pane) => accounts.get(pane.pty.ptyId),
    noteRestarted: (ptyId, acct, ctx) => {
      if (ctx?.previousPtyId) {
        accounts.delete(ctx.previousPtyId)
      }
      accounts.set(ptyId, acct)
      const idx = panes.findIndex((p) => p.pty.ptyId === ctx?.previousPtyId)
      if (idx !== -1) {
        panes[idx] = makePane(ptyId, panes[idx].paneKey, ctx?.session?.id ?? null)
      }
    }
  }
  const mover = new AutomaticPaneMover({
    isSwitchingEnabled: () => true,
    phaseOf: () => 'rest',
    restartRefusalBeforeStop: () => null,
    restartAgentPaneInPlace: async (ptyId) => ({ ok: true, ptyId: `${ptyId}-next` })
  })

  expect((await mover.movePane('claude', adapter, panes[0])).moved).toBe(true)
  hostAccount = 'acct-c'
  expect((await mover.movePane('claude', adapter, panes[1])).moved).toBe(true)
  expect(panes.map((p) => accounts.get(p.pty.ptyId))).toEqual(['acct-b', 'acct-c', 'acct-d'])
})

it('prunes orphaned Claude restart notes and caches account snapshots across busy panes until the host selection changes', async () => {
  const ptysById = new Map<string, RuntimePtyWorktreeRecord>()
  const restartedClaudePanes = new Map<
    string,
    { session: { key: 'session_id'; id: string }; accountId: string | null | undefined }
  >()
  for (let i = 0; i < 100; i += 1) {
    ptysById.set(`busy-${i}`, makePty(`busy-${i}`))
    restartedClaudePanes.set(`evicted-${i}`, {
      session: { key: 'session_id', id: `s-${i}` },
      accountId: 'acct-b'
    })
  }
  let host = 'acct-b'
  const getSnapshot = vi.fn(() => ({
    activeAccountId: host,
    accounts: [],
    systemDefaultId: null,
    systemDefaultConfigDir: '/tmp/sys',
    managedConfigDirById: { 'acct-a': '/tmp/a', 'acct-b': '/tmp/b' }
  }))
  const rt: AutomaticTerminalRuntime = {
    ptysById,
    ptyController: () => null,
    restartedClaudePanes,
    getClaudeSelectionEpoch: () => 1,
    handleByPtyId: new Map(),
    claudeAgentTeams: { holdsHandle: () => false },
    accounts: { getClaudeAccountsSnapshot: getSnapshot },
    store: () => ({
      getSettings: () => ({ activeClaudeManagedAccountIdsByRuntime: { host, wsl: {} } })
    }),
    isReattachedPty: () => false,
    paneOfPty: (pty) => ({ paneKey: pty ? `tab:${pty.ptyId}` : null }),
    listClaudePanes: () =>
      Array.from(ptysById.values()).map((pty) => ({
        pty,
        session: { key: 'session_id' as const, id: pty.ptyId }
      })),
    claudePaneOf: () => null,
    getAgentStatusRowsForPane: () => []
  }
  const adapter = createClaudeAutomaticTerminalAdapter(rt)

  await adapter.panes()
  expect(restartedClaudePanes.size).toBe(0)
  expect(adapter.hostAccount()).toBe('acct-b')
  expect(getSnapshot).toHaveBeenCalledTimes(1)

  // A switch that keeps running sessions changes the saved selection without bumping the epoch.
  host = 'acct-c'
  expect(adapter.hostAccount()).toBe('acct-c')
  expect(getSnapshot).toHaveBeenCalledTimes(2)
})
