import type { GitHubIssueOrPRLink } from '../../../../../../shared/github/repositories/links'
import type { GitHubWorkItem } from '@/store/github/github-slice-contract'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { TaskSourceContext } from '../../../../../../shared/work-items/task-source-context'

export async function lookupCmdJGitHubUrlWorkItem(_args: {
  link: GitHubIssueOrPRLink
  repo: Pick<Repo, 'id' | 'path'> | null
  sourceContext: TaskSourceContext | null
}): Promise<GitHubWorkItem | null> {
  return null
}
