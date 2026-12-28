import { createHash } from 'node:crypto'
import type {
  GitSourceApplyResult,
  GitSourceChange,
  GitSourceFileReview,
  GitSourceItem,
  GitSourceItemKind,
  GitSourceItemReason
} from '../../shared/git-sources/git-sources'

/** One item's state, with the way to show and to make its change. */
export type PlannedGitItem = GitSourceItem & {
  review(): Promise<GitSourceFileReview[]>
  apply(): Promise<Pick<GitSourceApplyResult, 'outcome' | 'reason' | 'detail'>>
}

export function plannedGitItem(
  item: {
    kind: GitSourceItemKind
    name: string
    change: GitSourceChange
    reason?: GitSourceItemReason
    detail: string
    missingEnv?: string[]
    /** Content identities on this computer and in the repository. */
    current: string | null
    incoming: string | null
  },
  actions: Pick<PlannedGitItem, 'review' | 'apply'>
): PlannedGitItem {
  const { current, incoming, ...view } = item
  const token = createHash('sha256')
    .update(JSON.stringify([item.kind, item.name, item.change, current, incoming]))
    .digest('hex')
  return { ...view, token, ...actions }
}

export const isPendingGitItem = ({ change }: GitSourceItem): boolean =>
  change === 'add' || change === 'update' || change === 'remove'
