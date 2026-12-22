import type {
  HostedReviewCreationEligibility,
  HostedReviewInfo,
  HostedReviewProvider
} from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { Worktree } from '../../../../../../shared/worktree/types'

type SourceControlSuppressionWorktree = Pick<Worktree, 'linkedGiteaPR'>

export type SourceControlSuppressedGitHubPRState = {
  number: number
  status: 'matched' | 'pending'
}

export function resolveSourceControlSuppressedGitHubPRState(_args: {
  worktree: SourceControlSuppressionWorktree | null
  isFolder: boolean
  provider: HostedReviewProvider
  hasMatchingSuppressedPR: boolean
  hostedReview: HostedReviewInfo | null
  hostedReviewCreation: HostedReviewCreationEligibility | null
  isHostedReviewCreationLoading: boolean
  hostedReviewCreationRequestFailed: boolean
}): SourceControlSuppressedGitHubPRState | null {
  return null
}
