import { translate } from '@/i18n/i18n'
import type { PRComment } from '@/lib/source-control/review/presentation/comment-types'
import type {
  GitLabDiscussionResolveResult,
  GitLabProjectRef,
  GitLabWorkItemDetails
} from '@/lib/work-items/removed-work-item-types'
import type { HostedReviewInfo as ChecksPanelReview } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'

export function isGitLabChecksPanelReview(
  _review: ChecksPanelReview | null
): _review is ChecksPanelReview & { gitlabProject?: GitLabProjectRef } {
  return false
}

export function gitLabMRCommentsToPRComments(
  _comments: GitLabWorkItemDetails['comments'] | undefined
): PRComment[] {
  return []
}

export async function fetchGitLabMRDetailsForChecks(_args: {
  repoPath: string
  repoId?: string
  iid: number
  repoOwnerExecutionHostId?: string
  background?: boolean
  projectRef?: GitLabProjectRef
}): Promise<GitLabWorkItemDetails | null> {
  return null
}

export async function resolveGitLabMRDiscussionForChecks(_args: {
  repoPath: string
  repoId?: string
  iid: number
  discussionId: string
  resolved: boolean
  repoOwnerExecutionHostId?: string
  projectRef?: GitLabProjectRef
}): Promise<GitLabDiscussionResolveResult> {
  return {
    ok: false,
    error: translate('sourceControl.removedProvider.gitlab', 'GitLab integration removed')
  }
}
