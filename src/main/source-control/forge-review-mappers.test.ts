import { describe, expect, it } from 'vitest'
import type { HostedReviewInfo } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import type { CheckStatus } from '../../shared/github/pull-requests/pull-request-types'
import {
  isGitHubMergeabilityComputing,
  resolveGitHubPRMergeState
} from '../../shared/github/pull-requests/merge/pull-request-merge-state'
import { mapGiteaPullRequest } from '../gitea/pull-request-mappers'
import { mapGiteaReview } from './forge-review-mappers'

function mergeState(review: HostedReviewInfo) {
  const input = {
    state: review.state,
    mergeable: review.mergeable,
    mergeableUnreported: review.mergeableUnreported,
    mergeStateStatus: review.mergeStateStatus,
    checksStatus: review.status
  }
  return { ...resolveGitHubPRMergeState(input), computing: isGitHubMergeabilityComputing(input) }
}

const giteaReview = (status: CheckStatus): HostedReviewInfo =>
  mapGiteaReview(
    mapGiteaPullRequest(
      { number: 7, title: 'PR', state: 'open', html_url: 'https://gitea.test/pr/7' },
      status
    )!
  )

describe('provider mergeability that is not reported', () => {
  it('gitea keeps the checks fallback and never reads as computing', () => {
    expect(mergeState(giteaReview('success'))).toMatchObject({
      kind: 'checks_passed',
      directMergeAvailable: true,
      computing: false
    })
    expect(mergeState(giteaReview('pending'))).toMatchObject({ kind: 'checking', computing: false })
  })
})
