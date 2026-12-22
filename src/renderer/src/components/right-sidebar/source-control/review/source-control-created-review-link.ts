import type { HostedReviewProvider } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'

type WorktreeReviewLink = Partial<{
  linkedGiteaPR: number
}>

type HostedReviewLookupLink = Partial<{
  linkedGiteaPR: number
}>

export type CreatedHostedReviewLink = {
  worktree: WorktreeReviewLink
  lookup: HostedReviewLookupLink
}

export function resolveCreatedHostedReviewLink(
  provider: HostedReviewProvider,
  number: number
): CreatedHostedReviewLink {
  switch (provider) {
    case 'gitea':
      return { worktree: { linkedGiteaPR: number }, lookup: { linkedGiteaPR: number } }
    case 'unsupported':
      return { worktree: {}, lookup: {} }
  }
}
