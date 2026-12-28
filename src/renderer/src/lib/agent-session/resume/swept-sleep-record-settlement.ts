import { retireSleepRecordInMain } from './sleep-record-retirement'
import { appStoreActions } from '@/store/actions'
import type { SleepingAgentSessionRecord } from '../../../../../shared/agent-session/lifecycle/agent-session-resume'
import { isWorkspaceSleepRecord } from '../../../../../shared/workspace/lifecycle/workspace-sleep'
import { activationTreatsNoteAsFinished } from './sleeping-agent-pane-ownership'

// A stranded workspace sleep record is the only handle to an unfinished session, never passive history.
export function sweepTreatsAsFinished(record: SleepingAgentSessionRecord): boolean {
  return activationTreatsNoteAsFinished(record) && !isWorkspaceSleepRecord(record)
}

export function settleSweptRecord(record: SleepingAgentSessionRecord): void {
  appStoreActions.clearSleepingAgentSession(record.paneKey)
  retireSleepRecordInMain(record)
}
