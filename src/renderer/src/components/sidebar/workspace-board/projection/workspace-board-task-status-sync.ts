import type {
  WorkspaceStatus,
  WorkspaceStatusDefinition,
  Worktree
} from '../../../../../../shared/worktree/types'
import { getWorkspaceStatus } from '../../../../../../shared/workspace/status/workspace-statuses'

export type WorkspaceBoardTaskStatusSyncResult = {
  updated: number
  skipped: number
  failed: number
  messages: WorkspaceBoardTaskStatusSyncMessage[]
}

export type WorkspaceBoardTaskStatusSyncMessage =
  | { kind: 'issue-read-failed'; issueIdentifier: string }
  | { kind: 'missing-workflow-state'; statusLabel: string }
  | { kind: 'ambiguous-workflow-state'; statusLabel: string }
  | { kind: 'update-failed'; issueIdentifier: string; detail?: string }
  | { kind: 'provider-error'; issueIdentifier: string; detail?: string }
  | { kind: 'owner-ambiguous'; issueIdentifier: string }
  | { kind: 'unexpected-error'; detail?: string }

export type SyncWorkspaceBoardTaskStatusesArgs = {
  worktreeKeys: readonly string[]
  targetStatus: WorkspaceStatusDefinition
  worktreesByKey: ReadonlyMap<
    string,
    Pick<Worktree, 'linkedLinearIssue' | 'linkedLinearIssueWorkspaceId'>
  >
  settings?: unknown
  getSettingsForWorktree?: (worktreeKey: string) => unknown
  getLatestWorkspaceStatus: (worktreeKey: string) => WorkspaceStatus | null | undefined
  deps?: Record<string, unknown>
}

export type WorkspaceBoardTaskStatusSyncRequest = {
  worktreeKeys: string[]
  targetStatus: WorkspaceStatusDefinition
}

export function getWorkspaceBoardTaskStatusSyncRequest(args: {
  enabled: boolean
  worktreeKeys: readonly string[]
  status: WorkspaceStatus
  worktreesByKey: ReadonlyMap<string, Pick<Worktree, 'workspaceStatus'>>
  workspaceStatuses: readonly WorkspaceStatusDefinition[]
}): WorkspaceBoardTaskStatusSyncRequest | null {
  if (!args.enabled || args.worktreeKeys.length === 0) {
    return null
  }
  const targetStatus = args.workspaceStatuses.find((item) => item.id === args.status)
  if (!targetStatus) {
    return null
  }
  const changedWorktreeKeys = [...new Set(args.worktreeKeys)].filter((key) => {
    const worktree = args.worktreesByKey.get(key)
    return worktree ? getWorkspaceStatus(worktree, args.workspaceStatuses) !== args.status : false
  })
  if (changedWorktreeKeys.length === 0) {
    return null
  }
  return { worktreeKeys: changedWorktreeKeys, targetStatus }
}

export async function syncWorkspaceBoardTaskStatuses(
  _args: SyncWorkspaceBoardTaskStatusesArgs
): Promise<WorkspaceBoardTaskStatusSyncResult> {
  return { updated: 0, skipped: 0, failed: 0, messages: [] }
}
