import type { HostedReviewInfo } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import type { GiteaPullRequestInfo } from '../gitea/pull-request-mappers'

function unreportedMergeability(
  mergeable: HostedReviewInfo['mergeable']
): Pick<HostedReviewInfo, 'mergeableUnreported'> {
  return mergeable === 'UNKNOWN' ? { mergeableUnreported: true } : {}
}

export function mapGiteaReview(pr: GiteaPullRequestInfo): HostedReviewInfo {
  return {
    provider: 'gitea',
    number: pr.number,
    title: pr.title,
    state: pr.state,
    url: pr.url,
    status: pr.status,
    updatedAt: pr.updatedAt,
    mergeable: pr.mergeable,
    ...unreportedMergeability(pr.mergeable),
    ...(pr.headSha ? { headSha: pr.headSha } : {})
  }
}
