import type { BaseRefSearchResult } from '../../../../shared/repository/repo-types'
import { branchRefLabel, branchRefLabels } from '../../../../shared/git/refs/branch-ref-label'
import { isSmartWorkspaceSourceQueryWithinLimit } from '../../../../shared/new-workspace/smart-workspace-source-query'
import type {
  GitHubWorkItem,
  GitLabWorkItem,
  JiraIssue,
  LinearCollectionResult,
  LinearIssue
} from './removed-work-item-types'

export {
  SMART_WORKSPACE_SOURCE_QUERY_MAX_BYTES,
  isSmartWorkspaceSourceQueryWithinLimit
} from '../../../../shared/new-workspace/smart-workspace-source-query'

export type SmartNameMode = 'smart' | 'github' | 'gitlab' | 'branches' | 'linear' | 'jira' | 'text'

export type SmartWorkspaceSourceRow =
  | { kind: 'use-name'; value: string; name: string }
  | { kind: 'create-branch'; value: string; name: string }
  | { kind: 'github'; value: string; item: GitHubWorkItem }
  | { kind: 'gitlab'; value: string; item: GitLabWorkItem }
  | { kind: 'branch'; value: string; refName: string; localBranchName: string; label?: string }
  | { kind: 'linear'; value: string; issue: LinearIssue }
  | { kind: 'jira'; value: string; issue: JiraIssue }

type LinearIssueSourceInput = LinearIssue[] | LinearCollectionResult<LinearIssue> | null | undefined

const EMPTY_HINT_BY_MODE: Record<SmartNameMode, string> = {
  smart: 'Start typing to create a name or find a branch.',
  github: 'No matching items.',
  gitlab: 'No matching items.',
  branches: 'No matching branches.',
  linear: 'No matching items.',
  jira: 'No matching items.',
  text: ''
}

export function getSmartWorkspaceEmptyHint(mode: SmartNameMode): string {
  return EMPTY_HINT_BY_MODE[mode]
}

export function getJiraIssueSearchQuery(_query: string): string | null {
  return null
}

export function isBlockingJiraUrlIntent(_mode: SmartNameMode, _value: string): boolean {
  return false
}

export function isBlockingTaskUrlResolution(_args: {
  sourceIntent: 'github' | 'gitlab' | null
  isQueryStale: boolean
  githubLoading: boolean
  gitlabLoading: boolean
}): boolean {
  return false
}

export function getBranchSearchRequest({
  branchesEnabled,
  disabled,
  textOnly,
  mode,
  selectedRepoId,
  query,
  limit
}: {
  branchesEnabled?: boolean
  disabled: boolean
  textOnly: boolean
  mode: SmartNameMode
  selectedRepoId: string | null
  query: string
  limit: number
}): { repoId: string; query: string; limit: number } | null {
  if (
    branchesEnabled === false ||
    disabled ||
    textOnly ||
    !isSmartWorkspaceSourceQueryWithinLimit(query) ||
    !selectedRepoId
  ) {
    return null
  }
  const trimmedQuery = query.trim()
  const shouldSearchBranches = mode === 'branches' || (mode === 'smart' && trimmedQuery.length > 0)
  if (!shouldSearchBranches) {
    return null
  }
  return { repoId: selectedRepoId, query: trimmedQuery, limit }
}

export function getVisibleHeldProviderResults<T>({
  items,
  value,
  debouncedQuery
}: {
  items: readonly T[]
  value: string
  debouncedQuery: string
}): T[] {
  if (!isSmartWorkspaceSourceQueryWithinLimit(value)) {
    return []
  }
  if (value.trim() === '' && debouncedQuery.trim() !== '') {
    return []
  }
  return items.slice()
}

export function getVisibleBranchResults({
  branches,
  mode,
  value,
  debouncedQuery,
  resultQuery,
  resultRepoId,
  selectedRepoId
}: {
  branches: readonly BaseRefSearchResult[]
  mode: SmartNameMode
  value: string
  debouncedQuery?: string
  resultQuery?: string | null
  resultRepoId?: string | null
  selectedRepoId?: string | null
}): BaseRefSearchResult[] {
  if (resultRepoId && selectedRepoId && resultRepoId !== selectedRepoId) {
    return []
  }
  if (mode === 'smart' && value.trim() === '') {
    return []
  }
  return getVisibleHeldProviderResults({
    items: branches,
    value,
    debouncedQuery: debouncedQuery ?? resultQuery ?? value
  })
}

export function shouldHoldSourceResultsForQuery({
  value,
  debouncedQuery,
  loading
}: {
  value: string
  debouncedQuery: string
  loading: boolean
}): boolean {
  return loading || value.trim() !== debouncedQuery.trim()
}

export function buildSmartWorkspaceSourceRows({
  branches,
  mode,
  resultLimit,
  value
}: {
  branches: BaseRefSearchResult[]
  githubItems?: GitHubWorkItem[]
  githubUrlIntent?: unknown
  gitlabAvailable?: boolean
  gitlabItems?: GitLabWorkItem[]
  gitlabUrlIntent?: unknown
  jiraIntent?: boolean
  jiraIssue?: JiraIssue | null
  jiraIssues?: JiraIssue[]
  linearAvailable?: boolean
  linearIssues?: LinearIssueSourceInput
  linearUrlIntentOwnsResults?: boolean
  mode: SmartNameMode
  resultLimit: number
  value: string
}): SmartWorkspaceSourceRow[] {
  if (!isSmartWorkspaceSourceQueryWithinLimit(value)) {
    return []
  }
  const trimmed = value.trim()
  const nextRows: SmartWorkspaceSourceRow[] = []
  if (trimmed && mode === 'smart') {
    nextRows.push({ kind: 'use-name', value: 'use-name', name: trimmed })
  }
  if (mode === 'text') {
    return nextRows
  }
  const shouldShowBranches = mode === 'branches' || (mode === 'smart' && trimmed.length > 0)
  if (shouldShowBranches) {
    const branchExactMatch = branches.some(
      (branch) => branchRefLabel(branch.refName) === trimmed || branch.localBranchName === trimmed
    )
    if (trimmed && mode === 'branches' && !branchExactMatch) {
      nextRows.push({ kind: 'create-branch', value: 'create-branch', name: trimmed })
    }
    const labels = branchRefLabels(branches.map((branch) => branch.refName))
    nextRows.push(
      ...branches.map((branch) => ({
        kind: 'branch' as const,
        value: `branch-${branch.refName}`,
        refName: branch.refName,
        ...(labels.get(branch.refName) !== branchRefLabel(branch.refName)
          ? { label: labels.get(branch.refName) }
          : {}),
        localBranchName: branch.localBranchName
      }))
    )
  }
  return nextRows.slice(0, resultLimit + 1)
}
