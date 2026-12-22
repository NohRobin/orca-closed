import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import type { HostedReviewProvider } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import type { HostedReviewCreationProvider } from '../../shared/source-control/hosted-review/hosted-review-creation-providers'
import type { HostedReviewExecutionOptions } from './hosted-review-git-options'

export function reviewCopy(_provider: HostedReviewProvider): {
  shortLabel: 'PR' | 'MR'
  reviewLabel: 'pull request' | 'merge request'
  providerName: string
  authInstruction: string
} {
  return {
    shortLabel: 'PR',
    reviewLabel: 'pull request',
    providerName: 'Gitea',
    authInstruction: 'Set ORCA_GITEA_TOKEN and Gitea server URL in Settings > Integrations'
  }
}

export async function isProviderAuthenticated(
  provider: HostedReviewCreationProvider,
  _repoPath: string,
  _executionHostId: ExecutionHostId,
  _options: HostedReviewExecutionOptions = {}
): Promise<boolean> {
  if (provider === 'gitea') {
    return (await import('../gitea/pull-request-creation')).isGiteaReviewCreationAuthenticated()
  }
  return false
}
