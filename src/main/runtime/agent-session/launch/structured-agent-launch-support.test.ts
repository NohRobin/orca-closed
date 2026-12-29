import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runProcess } from '@orca/process-host'
import type * as CommandResolution from '../../../native-chat/agent-launch/structured-agent-command-resolution'
import {
  resolveHostStructuredAgentCreateSupport,
  structuredAgentLaunchAdmission
} from './structured-agent-launch-support'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

vi.mock('@orca/process-host', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runProcess: vi.fn()
}))
vi.mock(
  '../../../native-chat/agent-launch/structured-agent-command-resolution',
  async (importOriginal) => {
    const original = await importOriginal<typeof CommandResolution>()
    return {
      ...original,
      bareCommandAbsentFromSpawnPath: vi.fn(async () => true)
    }
  }
)
vi.mock('../environment/structured-agent-shell-environment', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resolveHostAgentBaseEnvironment: async () => ({ PATH: '', HOME: '/nonexistent-home' }),
  refreshHostAgentBaseEnvironmentAfterMiss: async () => {}
}))

const runtime = { requireStore: () => ({ getSettings: () => ({}) }) }

function admit(agent: string, admitMissingCli = true) {
  return structuredAgentLaunchAdmission(agent, async () => process.cwd(), runtime, admitMissingCli)
}

describe('structuredAgentLaunchAdmission', () => {
  beforeEach(() => {
    vi.mocked(runProcess).mockReset()
  })

  it('admits a missing Claude Code or OpenCode CLI so new chats offer the offline install guide', async () => {
    expect(await admit('opencode')).toEqual({ supported: true })
    expect(await admit('opencode2')).toEqual({ supported: true })
    expect(runProcess).not.toHaveBeenCalled()
  })

  it('refuses a missing CLI to a resume or a launch with no chat tab, so each keeps its terminal', async () => {
    const support = (options: {
      resumesConversation?: boolean
      requireInstalledChatProgram?: boolean
    }) =>
      resolveHostStructuredAgentCreateSupport({
        agent: 'opencode',
        workspacePath: async () => process.cwd(),
        location: {
          executionHostId: LOCAL_EXECUTION_HOST_ID,
          wslDistro: null,
          workspaceId: 'wt-1',
          workspaceKind: 'git-worktree'
        },
        runtime,
        ...options
      })
    expect(await support({ resumesConversation: true })).toEqual({
      supported: false,
      reason: 'agent'
    })
    expect(await support({ requireInstalledChatProgram: true })).toEqual({
      supported: false,
      reason: 'agent'
    })
    expect(await support({})).toEqual({ supported: true })
  })

  it('still refuses a missing OpenCode 2 CLI on resume so it falls back to OpenCode', async () => {
    expect(await admit('opencode2', false)).toEqual({ supported: false })
    expect(runProcess).not.toHaveBeenCalled()
  })
})
