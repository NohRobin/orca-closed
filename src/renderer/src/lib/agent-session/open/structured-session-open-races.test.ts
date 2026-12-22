import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { useAppStore } from '@/store'
import { layoutApplyTestTransport } from '@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture'
import { afterPendingEntityTabs } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import {
  drawTabsFromMain,
  type TabsDrawnFromMain
} from '@/store/slices/tabs/tabs-drawn-from-main.test-fixture'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import {
  WT,
  resetWebSessionTabsSyncTestState
} from '@/runtime/web-session-tabs-sync/testing/web-session-tabs-sync.test-fixture'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import type * as RuntimeRpcCallModule from '@/runtime/rpc/calls/runtime-rpc-call'
import type * as RuntimeCapabilityProof from '@/runtime/rpc/compatibility/runtime-capability-proof'
import type * as WorktreeActivation from '@/lib/workspace/activation/worktree-activation'
import { activateAiVaultStructuredSession } from './activate-ai-vault-structured-session'

import { readBotGroupsForOpen, refreshBotHostGroups } from '../../bot-group-list'
import { openBotGroup, startBotGroupThread } from '../../bot-group-catalog'
import { publishBotGroups } from '../../bot-group-catalog-snapshot'

const rpc = vi.hoisted(() => vi.fn<(method: string) => Promise<unknown>>())
const activateFolder = vi.hoisted(() =>
  vi.fn<
    (
      id: string
    ) =>
      | { opened: { primaryTabId: string | null } }
      | { refused: { reason: string; failureNotified: boolean } }
  >()
)
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', async (importOriginal) => {
  const { ANSWERING_TRANSPORT, runtimeRpcClientWithLayoutApply } =
    await import('@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture')
  const withLayoutApply = runtimeRpcClientWithLayoutApply(
    await importOriginal<typeof RuntimeRpcCallModule>()
  )
  const mocked = {
    ...withLayoutApply,
    callRuntimeRpc: (
      target: Parameters<typeof withLayoutApply.callRuntimeRpc>[0],
      method: string,
      params?: unknown
    ) =>
      target.kind === 'local' && method === 'layout.apply'
        ? withLayoutApply.callRuntimeRpc(target, method, params)
        : rpc(method),
    callRuntimeRpcResponse: async (_host: unknown, method: string) => ({
      ok: true,
      result: await rpc(method)
    })
  }
  const transport = Object.getOwnPropertyDescriptor(withLayoutApply, ANSWERING_TRANSPORT)
  if (transport) {
    Object.defineProperty(mocked, ANSWERING_TRANSPORT, transport)
  }
  return mocked
})
vi.mock('@/runtime/workspace-layout/frames/runtime-layout-client', async (importOriginal) =>
  (
    await import('@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture')
  ).runtimeLayoutClientWithTestFrames(await importOriginal())
)
vi.mock('@/runtime/rpc/compatibility/runtime-capability-proof', async (load) => ({
  ...(await load<typeof RuntimeCapabilityProof>()),
  runtimeEnvironmentSupportsCapability: async () => true
}))
vi.mock('@/lib/workspace/activation/worktree-activation', async (load) => ({
  ...(await load<typeof WorktreeActivation>()),
  activateAndRevealWorktree: (worktreeId: string) => selectWorkspace(worktreeId),
  activateAndRevealFolderWorkspaceWithOutcome: (id: string) => activateFolder(id)
}))

const GROUP_MEMBER = 'bot-group-member-researcher'
const room: BotGroup = {
  id: 'research-room',
  name: 'Research',
  hostId: 'local',
  revision: 1,
  createdAt: 1,
  folder: 'research-room',
  folderWorkspaceId: 'research-home',
  replyMode: { kind: 'mentions' },
  members: [{ botId: 'researcher', sessionId: GROUP_MEMBER }]
}

function selectWorkspace(worktreeId: string) {
  useAppStore.setState({
    activeWorktreeId: worktreeId,
    activeWorkspaceKey: null,
    activeView: 'terminal'
  })
}

function located(sessionId: string, worktreeId = WT) {
  return { location: { kind: 'chat', sessionId, worktreeId } }
}

let main: TabsDrawnFromMain | undefined

beforeEach(async () => {
  resetWebSessionTabsSyncTestState()
  useAppStore.setState(useAppStore.getInitialState(), true)
  useAppStore.setState({ fetchFolderWorkspaces: async () => {} })
  selectWorkspace(WT)
  rpc.mockReset()
  activateFolder.mockReset().mockImplementation((id: string) => {
    selectWorkspace(`folder:${id}`)
    return { opened: { primaryTabId: null } }
  })
  main = await drawTabsFromMain(useAppStore)
})

afterEach(() => {
  main?.close()
  main = undefined
})

it('joins a cold host group-list read and opens the room for a member clicked during that read', async () => {
  const groups = Promise.withResolvers<{ groups: BotGroup[] }>()
  rpc.mockImplementation(async (method) => {
    if (method === 'bots.groups.list') {
      return groups.promise
    }
    return method === 'orchestration.partyLocation' ? located(GROUP_MEMBER) : { ok: false }
  })
  const list = refreshBotHostGroups('local')
  const session = { structuredSession: { sessionId: GROUP_MEMBER, workspaceId: WT } }
  const first = activateAiVaultStructuredSession(session, undefined, { kind: 'local' })
  const second = activateAiVaultStructuredSession(session, undefined, { kind: 'local' })
  await Promise.resolve()
  groups.resolve({ groups: [room] })
  await Promise.all([list, first, second])
  await main!.settle()

  const state = useAppStore.getState()
  expect(state.activeWorktreeId).toBe('folder:research-home')
  expect(state.getActiveTab('folder:research-home')?.entityId).toBe('research-room')
  expect(rpc.mock.calls).toEqual([['bots.groups.list']])
})

it('uses the history row’s paired host and opens its room when a newer group read wins', async () => {
  const older = Promise.withResolvers<{ groups: BotGroup[] }>()
  const host = 'runtime:web-env-1'
  const pairedRoom = { ...room, id: 'paired-room', folderWorkspaceId: 'paired-room-home' }
  useAppStore.setState({
    folderWorkspaces: [makeFolderWorkspace({ id: 'paired-room-home', executionHostId: host })]
  })
  rpc.mockImplementationOnce(() => older.promise)
  rpc.mockResolvedValue({ groups: [pairedRoom] })
  const initialRead = refreshBotHostGroups(host)
  const session = {
    structuredSession: { sessionId: GROUP_MEMBER, workspaceId: WT },
    executionHostId: host
  } as const
  const opening = activateAiVaultStructuredSession(session)
  try {
    await refreshBotHostGroups(host)
    await new Promise<void>((resolve) => setImmediate(resolve))
    await main!.settle()
    expect(useAppStore.getState().getActiveTab('folder:paired-room-home')).toMatchObject({
      entityId: 'paired-room',
      executionHostId: host
    })
  } finally {
    older.resolve({ groups: [] })
    await Promise.all([initialRead, opening])
  }
})

it.each(['rejects', 'times out'])(
  'returns unavailable when a pending group read %s',
  async (failure) => {
    publishBotGroups([room])
    const pending = Promise.withResolvers<{ groups: BotGroup[] }>()
    rpc.mockImplementation(() => pending.promise)
    const refreshed = refreshBotHostGroups('local').catch(() => undefined)
    const deadline = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(deadline.signal)
    try {
      const opening = readBotGroupsForOpen('local')
      if (failure === 'rejects') {
        pending.reject(new Error('Group list unavailable'))
      } else {
        deadline.abort(new DOMException('Group list timed out', 'TimeoutError'))
      }
      await expect(opening).resolves.toBeUndefined()
    } finally {
      timeout.mockRestore()
      pending.resolve({ groups: [room] })
      await refreshed
    }
  }
)

it('opens a known room while an unrelated group refresh is still pending', async () => {
  publishBotGroups([room])
  const groups = Promise.withResolvers<{ groups: BotGroup[] }>()
  rpc.mockImplementation(() => groups.promise)
  const refresh = refreshBotHostGroups('local')
  const session = { structuredSession: { sessionId: GROUP_MEMBER, workspaceId: WT } }
  const opening = activateAiVaultStructuredSession(session)
  try {
    await new Promise<void>((resolve) => setImmediate(resolve))
    await main!.settle()
    expect(useAppStore.getState().getActiveTab('folder:research-home')?.entityId).toBe(
      'research-room'
    )
  } finally {
    groups.resolve({ groups: [room] })
    await Promise.all([refresh, opening])
  }
})

it('opens a saved thread by its id, keeps same-titled threads apart, and reuses their tabs', async () => {
  const saved: BotGroup = {
    ...room,
    threads: ['a', 'b'].map((id) => ({
      id,
      createdAt: 1,
      title: 'Same',
      members: [{ botId: 'researcher', sessionId: `bot-group-member-${id}` }]
    }))
  }
  publishBotGroups([saved])
  const home = 'folder:research-home'
  const front = () => useAppStore.getState().getActiveTab(home)
  await openBotGroup(saved, 'b')
  const first = front()
  expect(first?.entityId).toBe('b')
  await openBotGroup(saved, 'a')
  expect(front()?.entityId).toBe('a')
  await openBotGroup(saved)
  expect(front()?.entityId).toBe('research-room')
  await openBotGroup(saved, 'b')
  expect(front()?.id).toBe(first?.id)
  expect(useAppStore.getState().unifiedTabsByWorktree[home]).toHaveLength(3)
})

it('adds and focuses one fresh thread per request without bringing back closed room tabs', async () => {
  const home = 'folder:research-home'
  const front = () => useAppStore.getState().getActiveTab(home)!
  const rooms = () => useAppStore.getState().unifiedTabsByWorktree[home].map((tab) => tab.entityId)
  // Main answered the room's tab open or close and its frame is drawn.
  const answered = (roomId: string) =>
    new Promise<void>((resolve) => afterPendingEntityTabs(home, roomId, resolve))
  let group: BotGroup = {
    ...room,
    members: [...room.members, { botId: 'writer', sessionId: 'bot-group-member-writer' }]
  }
  rpc.mockImplementation(async (method) => {
    if (method === 'bots.groups.newThread') {
      const threads = group.threads ?? []
      const id = `thread-${threads.length + 1}`
      const members = group.members.map(({ botId }) => ({
        botId,
        sessionId: `bot-group-member-${botId}-${id}`
      }))
      group = { ...group, threads: [...threads, { id, createdAt: 1, members }] }
      return { group, threadId: id }
    }
    return { groups: [group] }
  })

  await openBotGroup(group)
  await answered('research-room')
  const original = front()
  await startBotGroupThread(group)
  await answered('thread-1')
  useAppStore.getState().closeUnifiedTab(original.id)
  await answered('research-room')
  await openBotGroup(group)
  await answered('research-room')
  useAppStore.getState().closeOtherTabs(front().id)
  await answered('thread-1')
  expect(rooms()).toEqual(['research-room'])

  await startBotGroupThread(group)
  await answered('thread-2')
  expect(rooms()).toEqual(['research-room', 'thread-2'])
  expect(front()).toMatchObject({ contentType: 'room', entityId: 'thread-2' })

  await startBotGroupThread(group)
  await answered('thread-3')
  expect(rooms()).toEqual(['research-room', 'thread-2', 'thread-3'])
  expect(front()).toMatchObject({ contentType: 'room', entityId: 'thread-3' })
})

it('reuses a new thread opened from the group before its first layout frame arrives', async () => {
  const home = 'folder:research-home'
  const saved: BotGroup = {
    ...room,
    threads: [
      {
        id: 'fresh',
        createdAt: 1,
        members: [{ botId: 'researcher', sessionId: 'bot-group-member-fresh' }]
      }
    ]
  }
  rpc.mockResolvedValueOnce({ group: saved, threadId: 'fresh' }).mockResolvedValueOnce({
    groups: [saved]
  })
  await openBotGroup(room)
  await main!.settle()

  layoutApplyTestTransport.answerWith('pending')
  await startBotGroupThread(room)
  await openBotGroup(saved, 'fresh')
  layoutApplyTestTransport.answerWith('apply')
  layoutApplyTestTransport.answerPending()
  await main!.settle()

  const state = useAppStore.getState()
  const tabs = state.unifiedTabsByWorktree[home]
  expect(tabs.map((tab) => tab.entityId)).toEqual(['research-room', 'fresh'])
  expect(state.getActiveTab(home)?.id).toBe(tabs[1].id)
})

it('refreshes a stale host catalog on a miss and opens the newly listed group thread', async () => {
  publishBotGroups([room])
  const threadMember = 'bot-group-member-new-thread'
  const updatedRoom: BotGroup = {
    ...room,
    revision: 2,
    threads: [
      {
        id: 'thread-1',
        title: 'Follow-up',
        createdAt: 2,
        members: [{ botId: 'researcher', sessionId: threadMember }]
      }
    ]
  }
  rpc.mockResolvedValue({ groups: [updatedRoom] })

  const opened = await activateAiVaultStructuredSession(
    { structuredSession: { sessionId: threadMember, workspaceId: WT } },
    undefined,
    { kind: 'local' }
  )
  await main!.settle()

  expect(opened).toBe(true)
  expect(rpc.mock.calls).toEqual([['bots.groups.list']])
  expect(useAppStore.getState().getActiveTab('folder:research-home')?.entityId).toBe('thread-1')
})

it('handles BotGroupRoomUnavailableError without rejecting and respects abort without toasting', async () => {
  publishBotGroups([room])
  const unavailable = vi.fn()
  const feedbackDeps = {
    activate: vi.fn(),
    tabs: () => [],
    refresh: async () => {},
    reveal: async () => 'gone' as const,
    unavailable,
    gone: vi.fn(),
    hostCannotOpen: vi.fn()
  }

  activateFolder.mockReturnValueOnce({
    refused: { reason: 'workspace-missing', failureNotified: false }
  })
  rpc.mockResolvedValueOnce({ groups: [room] })
  await expect(
    activateAiVaultStructuredSession(
      { structuredSession: { sessionId: GROUP_MEMBER, workspaceId: WT } },
      { deps: feedbackDeps, retry: async () => {} },
      { kind: 'local' }
    )
  ).resolves.toBe(false)
  expect(unavailable).toHaveBeenCalledTimes(1)

  activateFolder.mockReturnValueOnce({
    refused: { reason: 'path-blocked', failureNotified: true }
  })
  await expect(
    activateAiVaultStructuredSession(
      { structuredSession: { sessionId: GROUP_MEMBER, workspaceId: WT } },
      { deps: feedbackDeps, retry: async () => {} },
      { kind: 'local' }
    )
  ).resolves.toBe(false)
  expect(unavailable).toHaveBeenCalledTimes(1)

  const pending = Promise.withResolvers<{ groups: BotGroup[] }>()
  rpc.mockImplementationOnce(() => pending.promise)
  const missingMember = 'bot-group-member-aborted'
  const abort = new AbortController()
  const aborted = activateAiVaultStructuredSession(
    { structuredSession: { sessionId: missingMember, workspaceId: WT } },
    { deps: { ...feedbackDeps, signal: abort.signal }, retry: async () => {} },
    { kind: 'local' }
  )
  const sibling = activateAiVaultStructuredSession(
    { structuredSession: { sessionId: missingMember, workspaceId: WT } },
    undefined,
    { kind: 'local' }
  )
  abort.abort()
  await expect(aborted).resolves.toBe(false)
  expect(unavailable).toHaveBeenCalledTimes(1)

  pending.resolve({
    groups: [{ ...room, members: [{ botId: 'researcher', sessionId: missingMember }] }]
  })
  await expect(sibling).resolves.toBe(true)
  await main!.settle()
  expect(useAppStore.getState().getActiveTab('folder:research-home')?.entityId).toBe(
    'research-room'
  )
})
