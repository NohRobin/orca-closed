import type { WorktreeSlice } from '../worktree-slice-contract'
import type { WorktreeSliceGet } from '../listing/worktree-slice-types'

export function createObserveTerminalGitHubPullRequestLink(
  _get: WorktreeSliceGet
): WorktreeSlice['observeTerminalGitHubPullRequestLink'] {
  return () => {
    // GitHub PR link observation removed.
  }
}
