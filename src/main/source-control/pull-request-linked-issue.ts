import type { HostedReviewProvider } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import type { PullRequestLinkedIssue } from '../../shared/source-control/ai/generation/pull-request-generation'
import type { WorkspaceLinkedItem } from '../../shared/worktree/types'
import type { GitRuntimeOptions } from '../git/command-runner/git-runtime-options'

export type PullRequestLinkedIssueMeta = {
  linkedIssue?: number | null
  linkedGitLabIssue?: number | null
  linkedWorkItem?: WorkspaceLinkedItem | null
}

type LocalGitOptions = Pick<GitRuntimeOptions, 'wslDistro' | 'admissionTier'>

export async function loadPullRequestLinkedIssue(_args: {
  meta: PullRequestLinkedIssueMeta | null | undefined
  provider?: HostedReviewProvider | null
  repoPath: string
  connectionId?: string | null
  localGitOptions?: LocalGitOptions
}): Promise<PullRequestLinkedIssue | null> {
  return null
}
