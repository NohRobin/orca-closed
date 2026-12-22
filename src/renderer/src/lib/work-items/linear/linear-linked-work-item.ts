import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { LinearIssue } from '../removed-work-item-types'
import type { LinkedWorkItemSummary } from '@/lib/workspace/creation/new-workspace'

export function isLinearLinkedWorkItem(
  _item: Pick<LinkedWorkItemSummary, 'provider' | 'linearIdentifier'> | null | undefined
): boolean {
  return false
}

export function getLinearLinkedWorkItemBranchName(
  _item:
    | Pick<LinkedWorkItemSummary, 'provider' | 'linearIdentifier' | 'linearBranchName'>
    | null
    | undefined
): string | undefined {
  return undefined
}

export function buildLinearIssueComposerData(
  issue: LinearIssue,
  source: TaskSourceContext | null
) {
  return {
    prefilledName: issue.identifier,
    linkedWorkItem: undefined as LinkedWorkItemSummary | undefined,
    ...(source ? { taskSourceContext: source } : {})
  }
}
