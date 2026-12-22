import type { Repo } from '../../../shared/repository/repo-types'

export type HostPRCacheRepo = Pick<Repo, 'id' | 'path' | 'connectionId' | 'executionHostId'>
export type HostPRBackfillEntryState = { verifiedAt?: number; inFlight: boolean }
export type WorkspaceCleanupPRBackfillRuntime = object

export async function backfillWorkspaceCleanupPRCache(_args: {
  store: unknown
  runtime?: WorkspaceCleanupPRBackfillRuntime | null
  worktreeId?: string
  worktreeIds?: readonly string[]
  includeClosedUnlinked?: boolean
  signal?: AbortSignal
}): Promise<void> {}

export function readWorkspaceCleanupPRVerifiedAt(_args: {
  store: unknown
  runtime?: WorkspaceCleanupPRBackfillRuntime | null
  repo: HostPRCacheRepo
  branch: string
  prNumber: number
}): number | undefined {
  return undefined
}

export function readWorkspaceCleanupPRBackfillState(_args: {
  store: unknown
  runtime?: WorkspaceCleanupPRBackfillRuntime | null
  repo: HostPRCacheRepo
  branch: string
  prNumber: number
}): HostPRBackfillEntryState {
  return { verifiedAt: undefined, inFlight: false }
}
