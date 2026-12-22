import type React from 'react'
import type { useAppStore } from '@/store'

import type { GitHubWorkItem } from '@/lib/work-items/removed-work-item-types'
import type { GitLabWorkItem } from '@/lib/work-items/removed-work-item-types'
import type { JiraIssue } from '@/lib/work-items/removed-work-item-types'
import type { LinearIssue } from '@/lib/work-items/removed-work-item-types'

import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type {
  SmartNameMode,
  SmartWorkspaceSourceRow
} from '@/lib/work-items/smart-workspace-source-results'

export type RepoOption = ReturnType<typeof useAppStore.getState>['repos'][number]

export type SmartWorkspaceNameFieldProps = {
  repos: readonly RepoOption[]
  selectedRepo?: RepoOption | null
  repoId: string
  onRepoChange: (repoId: string) => void
  value: string
  onValueChange: (value: string) => void
  onGitHubItemSelect: (item: GitHubWorkItem) => void
  /** Optional; when omitted, GitLab paste-URL detection is silently skipped. */
  onGitLabItemSelect?: (item: GitLabWorkItem) => void
  onBranchSelect: (refName: string, localBranchName: string) => void
  onLinearIssueSelect: (issue: LinearIssue) => void
  onJiraIssueSelect?: (issue: JiraIssue, sourceContext: TaskSourceContext) => void
  onOpenJiraSettings?: () => void
  selectedSource: SmartWorkspaceNameSelection | null
  onClearSelectedSource: () => void
  gitlabSourceContext?: TaskSourceContext | null
  linearSourceContext?: TaskSourceContext | null
  githubSourceContext?: TaskSourceContext | null
  jiraSourceContext?: TaskSourceContext | null
  inputRef?: React.RefObject<HTMLInputElement | null>
  inputId?: string
  onPlainEnter?: () => void
  disabled?: boolean
  disabledPlaceholder?: string
  textOnly?: boolean
  branchesEnabled?: boolean
  repoBackedSourcesDisabled?: boolean
  repoBackedSearchRepos?: readonly RepoOption[]
  allowCrossRepoProjectAdd?: boolean
  crossRepoSwitchTarget?: 'project' | 'task-source'
  onActiveSourceModeChange?: (mode: SmartNameMode) => void
}

export type SmartWorkspaceNameSelection = {
  kind:
    | 'gitea-pr'
    | 'gitea-issue'
    | 'github-pr'
    | 'github-issue'
    | 'gitlab-mr'
    | 'gitlab-issue'
    | 'branch'
    | 'linear'
    | 'jira'
  label: string
  url?: string
}

export type RowEntry = Extract<
  SmartWorkspaceSourceRow,
  { kind: 'use-name' | 'create-branch' | 'branch' }
>
export const SEARCH_DEBOUNCE_MS = 200
export const RESULT_LIMIT = 12
