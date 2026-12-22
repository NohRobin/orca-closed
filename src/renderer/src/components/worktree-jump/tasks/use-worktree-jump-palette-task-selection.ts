import { useCallback } from 'react'

import type { CmdJTaskSearchResult } from '../../cmd-j/task-search-results'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { WorktreeJumpPaletteStoreState } from '../state/use-worktree-jump-palette-store-state'
import type { WorktreeJumpPaletteTaskSearch } from './use-worktree-jump-palette-task-search'

type Input = Pick<
  WorktreeJumpPaletteStoreState,
  'visible' | 'workspaces' | 'recordFeatureInteraction'
> &
  Pick<WorktreeJumpPaletteTaskSearch, 'taskItems'> & {
    handleSelectWorktree: (worktree: Worktree) => void
    dismissForSelection: () => void
  }

export function useWorktreeJumpPaletteTaskSelection(_input: Input) {
  return useCallback(
    (_result: CmdJTaskSearchResult, _createWorkspace = false): void => undefined,
    []
  )
}
