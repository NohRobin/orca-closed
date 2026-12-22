import type { GitHubWorkItem, GitHubWorkItemDetails } from '../removed-work-item-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'

export async function lookupGitHubWorkItemForSource(_args: {
  repoPath: string
  repoId: string
  sourceContext?: TaskSourceContext | null
  number: number
  [key: string]: unknown
}): Promise<GitHubWorkItem | null> {
  return null
}

export async function lookupGitHubWorkItemByOwnerRepoForSource(_args: {
  repoPath: string
  repoId: string
  sourceContext?: TaskSourceContext | null
  owner: string
  repo: string
  host?: string
  number: number
  type: 'issue' | 'pr'
  [key: string]: unknown
}): Promise<GitHubWorkItem | null> {
  return null
}

export async function lookupGitHubWorkItemDetailsForSource(_args: {
  repoPath: string
  repoId: string
  sourceContext?: TaskSourceContext | null
  number: number
  type: 'issue' | 'pr'
  [key: string]: unknown
}): Promise<GitHubWorkItemDetails | null> {
  return null
}
