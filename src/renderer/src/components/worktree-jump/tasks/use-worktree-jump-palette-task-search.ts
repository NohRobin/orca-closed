import type { CmdJTaskSearchResult } from '../../cmd-j/task-search-results'
import type { WorktreeJumpPaletteStoreState } from '../state/use-worktree-jump-palette-store-state'
import type { WorktreeJumpPaletteLocalState } from '../state/use-worktree-jump-palette-local-state'
import type { WorktreeJumpPaletteFilter } from '../results/use-worktree-jump-palette-filter'

type Input = Pick<WorktreeJumpPaletteStoreState, 'visible' | 'repos' | 'settings'> &
  Pick<WorktreeJumpPaletteLocalState, 'query'> &
  Pick<WorktreeJumpPaletteFilter, 'filter' | 'hostOptions' | 'filterModel' | 'defaultHostId'>

const taskItems: { id: string; type: 'task'; result: CmdJTaskSearchResult }[] = []
const taskSearchFailures: string[] = []
export function useWorktreeJumpPaletteTaskSearch(_input: Input) {
  return {
    taskItems,
    taskSearchLoading: false,
    taskSearchPending: false,
    taskSearchFailures,
    retryTaskSearch: () => undefined
  }
}
export type WorktreeJumpPaletteTaskSearch = ReturnType<typeof useWorktreeJumpPaletteTaskSearch>
