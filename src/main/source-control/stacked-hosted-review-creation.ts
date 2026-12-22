import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import type {
  CreateStackedHostedReviewInput,
  CreateStackedHostedReviewResult
} from '../../shared/source-control/hosted-review/hosted-review-contracts'
import { stackedReviewFailure } from '../../shared/source-control/hosted-review/stacked-hosted-review-failure-copy'
import type { HostedReviewExecutionOptions } from './hosted-review-git-options'

export async function createStackedHostedReview(
  _repoPath: string,
  _input: CreateStackedHostedReviewInput,
  _executionHostId: ExecutionHostId,
  _options: HostedReviewExecutionOptions = {}
): Promise<CreateStackedHostedReviewResult> {
  return stackedReviewFailure('stack_github_only')
}
