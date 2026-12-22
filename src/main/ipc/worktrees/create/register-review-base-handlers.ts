import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'
import type { GitHubPrStartPoint, GitPushTarget } from '../../../../shared/worktree/types'
import type { WorktreeIpcContext } from '../worktree-ipc-context'

export function registerReviewBaseHandlers(
  _context: WorktreeIpcContext,
  ipc: IpcHandleRegistrar
): void {
  ipc.handle(
    'worktrees:resolvePrBase',
    async (): Promise<GitHubPrStartPoint | { error: string }> => ({
      error: 'GitHub pull request base resolution is not supported in this build.'
    })
  )

  ipc.handle(
    'worktrees:resolveMrBase',
    async (): Promise<
      { baseBranch: string; compareBaseRef?: string; pushTarget?: GitPushTarget } | { error: string }
    > => ({
      error: 'GitLab merge request base resolution is not supported in this build.'
    })
  )
}
