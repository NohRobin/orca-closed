// Minimal structural types retained for disabled external-connector renderer call sites.
import type { GitHubIssueOrPRLink } from '../../../../shared/github/repositories/links'
import { isWorkItemLinkQueryTooLarge } from '../../../../shared/new-workspace/work-item-link-query-bounds'
import type { LinkedWorkItemSummary } from '@/lib/workspace/creation/new-workspace'

export type GitHubWorkItem = {
  type: 'issue' | 'pr'
  number: number
  title: string
  url: string
  state?: string
  repoId: string
  body?: string | null
  branchName?: string
  headRefName?: string
  baseBranch?: string
  baseRefName?: string
  isCrossRepository?: boolean
  headSha?: string | null
  author?: { login?: string; avatarUrl?: string | null } | null
  labels: readonly { name: string; color?: string }[]
  updatedAt: string
  isDraft?: boolean
  [key: string]: unknown
}

export type GitHubWorkItemDetails = GitHubWorkItem & {
  comments?: readonly Record<string, unknown>[]
  [key: string]: unknown
}

export type GitLabProjectRef = {
  host: string
  path: string
  subfolder?: string | null
}

export type GitLabDiscussionResolveResult =
  | { ok: true; resolved: boolean }
  | { ok: false; error?: string }

export type GitLabWorkItemDetails = GitLabWorkItem & {
  comments?: readonly Record<string, unknown>[]
  [key: string]: unknown
}

export type GitLabWorkItem = {
  type: 'issue' | 'mr'
  number: number
  title: string
  url: string
  state?: string
  repoId: string
  branchName?: string
  targetBranch?: string
  baseRefName?: string
  isCrossRepository?: boolean
  [key: string]: unknown
}

export type LinearWorkspace = {
  id: string
  name: string
  urlKey?: string | null
  [key: string]: unknown
}

export type LinearConnectionStatus = {
  connected: boolean
  workspaces?: LinearWorkspace[]
  selectedWorkspaceId?: string | null
  [key: string]: unknown
}

export type LinearCollectionResult<T> = {
  items: T[]
  hasNextPage?: boolean
  endCursor?: string | null
}

export type LinearIssue = {
  id: string
  identifier: string
  title: string
  url: string
  branchName?: string | null
  workspaceId?: string | null
  workspaceName?: string | null
  organizationUrlKey?: string | null
  team?: { id: string; key: string; name?: string }
  state?: { id?: string; name?: string; color?: string; type?: string }
  [key: string]: unknown
}

export type JiraStatusCategory = 'new' | 'indeterminate' | 'done' | 'undefined'

export type JiraProject = {
  id?: string
  key: string
  name: string
  siteId?: string | null
  [key: string]: unknown
}

export type JiraConnectionStatus = {
  connected: boolean
  sites?: readonly Record<string, unknown>[]
  selectedSiteId?: string | null
  [key: string]: unknown
}

export type JiraIssue = {
  key: string
  summary?: string
  title?: string
  url?: string
  siteId?: string | null
  status?: { id?: string; name?: string; category?: JiraStatusCategory | string }
  [key: string]: unknown
}

export type GitHubWorkItemIdentity = {
  type: 'issue' | 'pr'
  number: number
  url?: string
}

export function resolveGitHubWorkItemIdentity(input: {
  type: 'issue' | 'pr'
  number: number
  url?: string
}): GitHubWorkItemIdentity {
  return { type: input.type, number: input.number, ...(input.url ? { url: input.url } : {}) }
}

export type GitHubLinkQuery = {
  query: string
  directNumber: number | null
  directLink?: GitHubIssueOrPRLink
  tooLarge?: boolean
}

export function normalizeGitHubLinkQuery(raw: string): GitHubLinkQuery {
  if (isWorkItemLinkQueryTooLarge(raw)) {
    return { query: '', directNumber: null, tooLarge: true }
  }
  return { query: raw.trim(), directNumber: null }
}

export function getJiraSourceHost(_url: string | null | undefined): string | null {
  return null
}

export function resolveJiraSourceHostId(_args?: unknown): string | null {
  return null
}

export function isGitLabIssueUrl(_url: string | null | undefined): boolean {
  return false
}

export function buildGitHubWorkspaceSource(item: GitHubWorkItem): LinkedWorkItemSummary {
  return {
    provider: 'github',
    type: item.type,
    number: item.number,
    title: item.title,
    url: item.url,
    repoId: item.repoId
  }
}

export function buildGitLabWorkspaceSource(item: GitLabWorkItem): LinkedWorkItemSummary {
  return {
    provider: 'gitlab',
    type: item.type,
    number: item.number,
    title: item.title,
    url: item.url,
    repoId: item.repoId
  }
}

export function buildLinearWorkspaceSource(issue: LinearIssue): LinkedWorkItemSummary {
  return {
    provider: 'linear',
    type: 'issue',
    number: 0,
    title: issue.title,
    url: issue.url,
    linearIdentifier: issue.identifier,
    ...(issue.workspaceId ? { linearWorkspaceId: issue.workspaceId } : {}),
    ...(issue.organizationUrlKey ? { linearOrganizationUrlKey: issue.organizationUrlKey } : {}),
    ...(issue.branchName ? { linearBranchName: issue.branchName } : {})
  }
}

export function buildJiraWorkspaceSource(issue: JiraIssue): LinkedWorkItemSummary {
  return {
    provider: 'jira',
    type: 'issue',
    number: 0,
    title: issue.summary ?? issue.title ?? issue.key,
    url: issue.url ?? '',
    jiraIdentifier: issue.key
  }
}
