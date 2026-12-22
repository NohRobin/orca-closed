import type { PRInfo } from '../../../../../../shared/github/pull-requests/pull-request-types'
import type {
  HostedReviewInfo,
  HostedReviewInfo as ChecksPanelReview
} from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'

export type ChecksPanelReviewSelectionInput = {
  hostedReview: HostedReviewInfo | null | undefined
  pr: PRInfo | null | undefined
  linkedPR: number | null
  suppressedGitHubPR: number | null
  linkedGitLabMR: number | null
  linkedBitbucketPR: number | null
  linkedAzureDevOpsPR: number | null
  linkedGiteaPR: number | null
}

export function selectChecksPanelReview({
  hostedReview,
  linkedGiteaPR
}: ChecksPanelReviewSelectionInput): ChecksPanelReview | null {
  return hostedReview?.provider === 'gitea' &&
    (linkedGiteaPR === null || hostedReview.number === linkedGiteaPR)
    ? hostedReview
    : null
}
