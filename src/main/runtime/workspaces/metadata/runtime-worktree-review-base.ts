import type { GitHubPrStartPoint, GitPushTarget } from '../../../../shared/worktree/types'
import { RuntimeRemoteFetchOperations } from '../../repositories/runtime-remote-fetch-operations'

export abstract class RuntimeWorktreeReviewBase extends RuntimeRemoteFetchOperations {
  async resolveManagedPrBase(_args: {
    repoSelector: string
    prNumber: number
    headRefName?: string
    baseRefName?: string
    isCrossRepository?: boolean
    wakeWslDistro?: boolean
  }): Promise<GitHubPrStartPoint | { error: string }> {
    return { error: 'GitHub pull request base resolution is not supported in this build.' }
  }

  async resolveManagedMrBase(_args: {
    repoSelector: string
    mrIid: number
    sourceBranch?: string
    targetBranch?: string
    isCrossRepository?: boolean
    wakeWslDistro?: boolean
  }): Promise<
    { baseBranch: string; compareBaseRef?: string; pushTarget?: GitPushTarget } | { error: string }
  > {
    return { error: 'GitLab merge request base resolution is not supported in this build.' }
  }
}
