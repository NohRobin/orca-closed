import { EMPTY_STRUCTURED_AGENT_SESSION } from '../../../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import { agentJournalSubmissionKey } from '../../../../../../../shared/agent-session/journal/agent-session-journal-item-key'

export function modelRefusalReadStates() {
  const before = {
    ...EMPTY_STRUCTURED_AGENT_SESSION,
    cursor: { epoch: 'read-epoch', sequence: 1 }
  }
  const after: typeof before = {
    ...before,
    cursor: { epoch: 'read-epoch', sequence: 3 },
    items: [
      {
        itemId: agentJournalSubmissionKey('model-failure'),
        revision: 0,
        sequence: 2,
        observedAt: 2,
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hello' }] }
      }
    ],
    submissions: []
  }
  return { before, after }
}
