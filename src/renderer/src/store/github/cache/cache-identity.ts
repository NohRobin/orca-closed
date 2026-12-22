import type { GitHubRepositoryIdentity as GitHubOwnerRepo } from '../../../../../shared/github/repositories/repository-identity'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { CacheEntry } from './cache-model'
import type { PRCheckDetail } from '../github-slice-contract'

function repoOwnerKey(ownerRepo: GitHubOwnerRepo): string {
  const host = (ownerRepo.host ?? 'github.com').trim().toLowerCase()
  return `${host}/${ownerRepo.owner.trim().toLowerCase()}/${ownerRepo.repo.trim().toLowerCase()}`
}

export function issueCacheSuffix(
  issueNumber: number | string,
  ownerRepo?: GitHubOwnerRepo
): string {
  return ownerRepo ? `issue::${repoOwnerKey(ownerRepo)}::${issueNumber}` : String(issueNumber)
}

export function issueCacheKey(
  repoPath: string,
  repoId: string | undefined,
  issueNumber: number | string,
  _settings?: Pick<GlobalSettings, 'activeRuntimeEnvironmentId'> | null,
  _connectionId?: string | null,
  executionHostId?: string | null,
  _hasRepoOwner = false,
  ownerRepo?: GitHubOwnerRepo
): string {
  const scope = executionHostId?.trim() || 'local'
  return `${scope}::${repoId ?? repoPath}::${issueCacheSuffix(issueNumber, ownerRepo)}`
}

export function sourceScopedRepoCacheKey(
  repoPath: string,
  repoId: string | undefined,
  suffix: string,
  _settings?: unknown,
  _connectionId?: string | null,
  executionHostId?: string | null,
  _sourceContext?: TaskSourceContext | null
): string {
  const scope = executionHostId?.trim() || 'local'
  return `${scope}::${repoId ?? repoPath}::${suffix}`
}

export function prChecksCacheSuffix(
  prNumber: number,
  prRepo?: GitHubOwnerRepo | null,
  headSha?: string
): string {
  const trimmed = headSha?.trim().toLowerCase()
  const base = prRepo
    ? `pr-checks::${repoOwnerKey(prRepo)}::${prNumber}`
    : `pr-checks::${prNumber}`
  return trimmed ? `${base}::head::${trimmed}` : base
}

export function prCommentsCacheSuffix(prNumber: number, prRepo?: GitHubOwnerRepo | null): string {
  return prRepo
    ? `pr-comments::${repoOwnerKey(prRepo)}::${prNumber}`
    : `pr-comments::${prNumber}`
}

export function getPRChecksCacheTtl(entry: CacheEntry<PRCheckDetail[]> | undefined): number {
  return entry?.data?.length === 0 ? 10_000 : 60_000
}

export type RepoCacheEviction = {
  owners: readonly string[]
  keptHostIds: ReadonlySet<ExecutionHostId>
}
