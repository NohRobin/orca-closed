import { expect, it } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import {
  setupMainOwnedWorkspace,
  TAB_ID,
  WORKTREE_ID
} from '../layout/main-owned-workspace-runtime-fixture'
import { dropStrandedSleepRecords } from './worktree-sleep-resume-records'

it('retires only unplaced records of the requested workspace, even when the saved tab id drifted', async () => {
  const main = await setupMainOwnedWorkspace()
  const record = (paneKey: string): SleepingAgentSessionRecord => ({
    paneKey,
    worktreeId: WORKTREE_ID,
    agent: 'claude',
    providerSession: { key: 'session_id', id: paneKey },
    prompt: '',
    state: 'working',
    origin: 'quit',
    capturedAt: 1000,
    updatedAt: 1000
  })
  const records = {
    'closed:1': record('closed:1'),
    'other:1': { ...record('other:1'), worktreeId: 'repo-1::/other' },
    'old:1': { ...record('old:1'), tabId: TAB_ID },
    'tab-1:7': { ...record('tab-1:7'), tabId: 'old' }
  }
  const result = dropStrandedSleepRecords(
    { ...main.session(), sleepingAgentSessionsByPaneKey: records },
    WORKTREE_ID,
    Object.keys(records)
  )
  expect(Object.keys(result?.sleepingAgentSessionsByPaneKey ?? {})).toEqual([
    'other:1',
    'old:1',
    'tab-1:7'
  ])
})
