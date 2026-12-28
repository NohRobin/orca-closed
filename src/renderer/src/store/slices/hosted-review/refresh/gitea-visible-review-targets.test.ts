import { expect, it } from 'vitest'
import { createTestStore, seedStore } from '../../../testing/app-store-test-fixture'
import { makeWorktree } from '../../worktrees/worktree.test-fixture'
import { getVisibleHostedReviewRefreshTargets } from './visible-hosted-review-refresh-targets'

// The action keeps its GitHub name, but an empty body leaves Gitea PRs and CI status unread.
it('plans a review read for a workspace reported as visible', async () => {
  const store = createTestStore()
  const worktree = makeWorktree({ id: 'repo::wt', repoId: 'repo', path: '/work/wt' })
  seedStore(store, {
    repos: [{ id: 'repo', path: '/work', displayName: 'repo', badgeColor: '#000', addedAt: 0 }],
    worktreesByRepo: { repo: [worktree] }
  })

  await store.getState().reportVisibleGitHubPRRefreshCandidates([worktree.id], 1)

  const targets = getVisibleHostedReviewRefreshTargets(store.getState(), store.getState)
  expect(targets).toHaveLength(1)
})
