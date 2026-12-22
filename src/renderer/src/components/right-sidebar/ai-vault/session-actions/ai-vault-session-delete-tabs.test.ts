import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { makePaneKey } from '../../../../../../shared/workspace-layout/stable-pane-id'
import { personWorkspaceKey } from '../../../../../../shared/workspace/identity/person-workspace-key'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'

const {
  closeTerminalTab,
  commitTerminalSurfaceClose,
  getStoreState,
  resolveStructuredAgentSessionOwner,
  sendLayoutCommandToOwner,
  startTerminalTabProviderRetirement
} = vi.hoisted(() => ({
  closeTerminalTab: vi.fn(),
  commitTerminalSurfaceClose: vi.fn(),
  getStoreState: vi.fn(),
  resolveStructuredAgentSessionOwner: vi.fn(),
  sendLayoutCommandToOwner: vi.fn(),
  startTerminalTabProviderRetirement: vi.fn()
}))

vi.mock('@/store/index', () => ({ useAppStore: { getState: getStoreState } }))
vi.mock('@/components/terminal/tab-lifecycle/terminal-tab-actions', () => ({
  closeTerminalTab
}))
vi.mock('@/runtime/native-chat/session-ownership/structured-agent-session-owner', () => ({
  resolveStructuredAgentSessionOwner
}))
vi.mock('@/runtime/workspace-layout/commands/layout-owner-command', () => ({
  sendLayoutCommandToOwner
}))
vi.mock('@/store/terminals/retirement/terminal-tab-close-providers', () => ({
  startTerminalTabProviderRetirement
}))
vi.mock('@/store/terminals/retirement/terminal-surface-close-intent', () => ({
  commitTerminalSurfaceClose
}))

const { executeAiVaultSessionDeleteWithTabClose, findAiVaultSessionOpenTabs } =
  await import('./ai-vault-session-delete-tabs')

function makeLookupState(
  slices: Record<string, unknown>
): Parameters<typeof findAiVaultSessionOpenTabs>[0] {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: narrow test fixture containing only the store slices findAiVaultSessionOpenTabs reads.
  return slices as unknown as Parameters<typeof findAiVaultSessionOpenTabs>[0]
}

function makeSession(overrides: Partial<AiVaultSession>): AiVaultSession {
  return {
    id: 'row-1',
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    agent: 'opencode',
    sessionId: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51',
    title: 'Test session',
    cwd: '/repo',
    branch: null,
    model: null,
    filePath:
      '/home/.opencode/sessions/2026/11/18/rollout-2026-11-18T10-00-00-0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51.jsonl',
    createdAt: null,
    updatedAt: null,
    modifiedAt: '2026-11-18T10:00:00.000Z',
    messageCount: 2,
    totalTokens: 100,
    previewMessages: [],
    queuedMessageCount: 0,
    subagentTranscriptCount: 0,
    resumeCommand: 'opencode resume 0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51',
    subagent: null,
    ...overrides
  }
}

afterEach(() => {
  closeTerminalTab.mockReset()
  commitTerminalSurfaceClose.mockReset()
  getStoreState.mockReset()
  resolveStructuredAgentSessionOwner.mockReset()
  startTerminalTabProviderRetirement.mockReset()
})

describe('findAiVaultSessionOpenTabs', () => {
  it('collects matching sole-pane tabs on the session host, excludes other hosts, and isolates split panes', () => {
    resolveStructuredAgentSessionOwner.mockImplementation((_state: unknown, worktreeId: string) =>
      worktreeId === 'wt-remote' ? 'runtime:env-1' : LOCAL_EXECUTION_HOST_ID
    )
    const session = makeSession({ agent: 'opencode2', sessionId: 'ses_1' })
    const leaf1 = '11111111-1111-4111-8111-111111111111'
    const leaf2 = '22222222-2222-4222-8222-222222222222'
    const leaf3 = '33333333-3333-4333-8333-333333333333'
    const leafKeep = '44444444-4444-4444-8444-444444444444'
    const leafSplitMatch = '55555555-5555-4555-8555-555555555555'
    const leafAllA = '66666666-6666-4666-8666-666666666666'
    const leafAllB = '77777777-7777-4777-8777-777777777777'
    const paneKey1 = makePaneKey('tab-local-1', leaf1)
    const paneKey2 = makePaneKey('tab-local-2', leaf2)
    const paneKey3 = makePaneKey('tab-remote', leaf3)
    const paneKeySplitMatch = makePaneKey('tab-split', leafSplitMatch)
    const paneKeyAllA = makePaneKey('tab-all-match', leafAllA)
    const paneKeyAllB = makePaneKey('tab-all-match', leafAllB)
    const state = makeLookupState({
      agentStatusByPaneKey: new Map([
        [
          paneKey1,
          {
            paneKey: paneKey1,
            worktreeId: 'wt-local',
            tabId: 'tab-local-1',
            // OSC 7501 reports OpenCode 2 panes as `opencode`.
            agentType: 'opencode',
            providerSession: { key: 'session_id', id: 'ses_1' }
          }
        ],
        [
          paneKey2,
          {
            paneKey: paneKey2,
            worktreeId: 'wt-local',
            tabId: 'tab-local-2',
            agentType: 'opencode2',
            providerSession: { key: 'session_id', id: 'ses_1' }
          }
        ],
        [
          paneKey3,
          {
            paneKey: paneKey3,
            worktreeId: 'wt-remote',
            tabId: 'tab-remote',
            agentType: 'opencode2',
            providerSession: { key: 'session_id', id: 'ses_1' }
          }
        ],
        [
          paneKeySplitMatch,
          {
            paneKey: paneKeySplitMatch,
            worktreeId: 'wt-local',
            tabId: 'tab-split',
            agentType: 'opencode2',
            providerSession: { key: 'session_id', id: 'ses_1' }
          }
        ],
        [
          paneKeyAllA,
          {
            paneKey: paneKeyAllA,
            worktreeId: 'wt-local',
            tabId: 'tab-all-match',
            agentType: 'opencode2',
            providerSession: { key: 'session_id', id: 'ses_1' }
          }
        ],
        [
          paneKeyAllB,
          {
            paneKey: paneKeyAllB,
            worktreeId: 'wt-local',
            tabId: 'tab-all-match',
            agentType: 'opencode',
            providerSession: { key: 'session_id', id: 'ses_1' }
          }
        ]
      ]),
      agentConversationsByPaneKey: {},
      sleepingAgentSessionsByPaneKey: {},
      tabsByWorktree: {
        'wt-local': [
          { id: 'tab-local-1' },
          { id: 'tab-local-2' },
          { id: 'tab-split' },
          { id: 'tab-all-match' }
        ],
        'wt-remote': [{ id: 'tab-remote' }]
      },
      terminalLayoutsByTabId: {
        'tab-local-1': { root: { type: 'leaf', leafId: leaf1 } },
        'tab-local-2': { root: { type: 'leaf', leafId: leaf2 } },
        'tab-remote': { root: { type: 'leaf', leafId: leaf3 } },
        'tab-split': {
          root: {
            type: 'split',
            direction: 'horizontal',
            ratio: 0.5,
            first: { type: 'leaf', leafId: leafKeep },
            second: { type: 'leaf', leafId: leafSplitMatch }
          },
          ptyIdsByLeafId: { [leafKeep]: 'pty-keep', [leafSplitMatch]: 'pty-delete' }
        },
        'tab-all-match': {
          root: {
            type: 'split',
            direction: 'horizontal',
            ratio: 0.5,
            first: { type: 'leaf', leafId: leafAllA },
            second: { type: 'leaf', leafId: leafAllB }
          }
        }
      },
      unifiedTabsByWorktree: {
        'wt-local': [
          {
            id: 'chat-tab-1',
            contentType: 'agent-session',
            entityId: 'ses_1',
            executionHostId: LOCAL_EXECUTION_HOST_ID
          }
        ]
      }
    })

    expect(findAiVaultSessionOpenTabs(state, session)).toEqual({
      agentSessionTabIds: ['chat-tab-1'],
      terminalTabIds: ['tab-local-1', 'tab-local-2', 'tab-all-match'],
      terminalPanes: [
        {
          paneKey: paneKeySplitMatch,
          worktreeId: 'wt-local',
          tabId: 'tab-split',
          leafId: leafSplitMatch
        }
      ]
    })
  })

  it("never finds a viewed person's chat tab, so deleting a session leaves their tabs alone", () => {
    const session = makeSession({ agent: 'opencode2', sessionId: 'ses_1' })
    const chatTab = (id: string) => ({
      id,
      contentType: 'agent-session',
      entityId: 'ses_1',
      executionHostId: LOCAL_EXECUTION_HOST_ID
    })
    const state = makeLookupState({
      agentStatusByPaneKey: new Map(),
      agentConversationsByPaneKey: {},
      sleepingAgentSessionsByPaneKey: {},
      tabsByWorktree: {},
      terminalLayoutsByTabId: {},
      unifiedTabsByWorktree: {
        'wt-local': [chatTab('own-chat-tab')],
        [personWorkspaceKey({ folderWorkspaceId: 'home', botId: 'bot-1', accountId: 'acct-1' })]: [
          chatTab('their-chat-tab')
        ]
      }
    })

    expect(findAiVaultSessionOpenTabs(state, session).agentSessionTabIds).toEqual(['own-chat-tab'])
  })
})

describe('executeAiVaultSessionDeleteWithTabClose', () => {
  it('deletes first and closes open surfaces only after success', async () => {
    const events: string[] = []
    const session = makeSession({ agent: 'claude' })

    const result = await executeAiVaultSessionDeleteWithTabClose({
      session,
      closeTabs: () => {
        events.push('close')
        return 1
      },
      waitForRelease: async () => {
        events.push('wait')
      },
      requestDelete: async () => {
        events.push('delete')
        return { outcome: 'deleted' }
      }
    })

    expect(result).toEqual({ outcome: 'deleted' })
    expect(events).toEqual(['delete', 'close'])
  })
})
