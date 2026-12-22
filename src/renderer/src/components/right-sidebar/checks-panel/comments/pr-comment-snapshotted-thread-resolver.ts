import type { GitLabProjectRef } from '@/lib/work-items/removed-work-item-types'
import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type {
  PendingPRCommentAiAckGithubResolveTarget,
  PendingPRCommentAiAckGitlabTarget
} from './pr-comments-ai-launch-ack'

/** Host outcome shape; GitLab reports a message, GitHub only reports success. */
export type SnapshottedThreadResolveOutcome = { ok: boolean; error?: string }

export type SnapshottedThreadResolverDeps = {
  provider: HostedReviewInfo['provider']
  githubResolveTarget?: PendingPRCommentAiAckGithubResolveTarget
  gitlabTarget?: PendingPRCommentAiAckGitlabTarget
  resolveReviewThread: (
    repoPath: string,
    prNumber: number,
    threadId: string,
    resolve: boolean,
    options: {
      repoId: string
      repoOwnerExecutionHostId?: string
      prRepo?: PendingPRCommentAiAckGithubResolveTarget['prRepo']
    }
  ) => Promise<boolean>
  resolveGitLabDiscussion: (args: {
    repoPath: string
    repoId: string
    iid: number
    discussionId: string
    resolved: boolean
    repoOwnerExecutionHostId: string
    projectRef?: GitLabProjectRef
  }) => Promise<SnapshottedThreadResolveOutcome>
  /** False once the panel moved to another review: host calls continue, UI writes stop. */
  isPanelStillOnLaunchReview: () => boolean
  onResolvedOptimistically: (threadId: string) => void
  onResolveFailed: (args: { threadId: string; error?: string }) => void
}

/** Use the snapshotted launch review for host resolves even if the panel switches before prompt delivery. */
export function buildSnapshottedThreadResolver(
  deps: SnapshottedThreadResolverDeps
): (threadId: string) => Promise<boolean> {
  return async (threadId: string): Promise<boolean> => {
    const outcome = await resolveOnHost(deps, threadId)
    if (!outcome.ok) {
      deps.onResolveFailed({ threadId, error: outcome.error })
      return false
    }
    // Gate optimistic rows to the launch review; guarded refresh reconciles whichever panel is showing.
    if (deps.isPanelStillOnLaunchReview()) {
      deps.onResolvedOptimistically(threadId)
    }
    return true
  }
}

async function resolveOnHost(
  _deps: SnapshottedThreadResolverDeps,
  _threadId: string
): Promise<SnapshottedThreadResolveOutcome> {
  return { ok: false }
}
