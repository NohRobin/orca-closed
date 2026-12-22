import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { GitHubIssueOrPRLink } from '../../../../../../shared/github/repositories/links'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { PaletteSearchResult } from './worktree-palette-search'
import type { Translate } from '@/i18n/use-translate'

export type CmdJTaskSourceUrl =
  | { provider: 'github'; link: GitHubIssueOrPRLink }
  | { provider: 'linear'; intent: { identifier: string; organizationUrlKey: string } }
  | {
      provider: 'gitlab'
      link: { type: 'mr' | 'issue'; number: number; slug: { host: string; path: string } }
    }
  | { provider: 'jira'; parsed: { issueKey: string; origin: string; sitePath?: string } }

export type CmdJTaskUrlCreatePreview = {
  provider: 'github' | 'gitlab' | 'jira'
  identifier: string
  subtitle: string
  createLabel: string
  kindLabel: string
  loading?: boolean
}

export function withResolvedCmdJGitHubPreview(
  preview: CmdJTaskUrlCreatePreview,
  _resolvedTitle: string | null,
  _loading: boolean
): CmdJTaskUrlCreatePreview {
  return preview
}

export function parseCmdJTaskSourceUrl(_query: string): CmdJTaskSourceUrl | null {
  return null
}

export function getCmdJTaskUrlCreatePreview(
  _intent: CmdJTaskSourceUrl,
  _t?: Translate
): CmdJTaskUrlCreatePreview | null {
  return null
}

export function matchWorktreePaletteTaskUrl(_args: {
  worktree: Worktree
  intent: CmdJTaskSourceUrl
  repo?: Repo
  review?: HostedReviewInfo | null
}): PaletteSearchResult | null {
  return null
}
