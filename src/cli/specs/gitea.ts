import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'
import type { GiteaRequest } from '../../shared/rpc-contract/source-control/gitea-params'

function command(
  operation: GiteaRequest['operation'],
  summary: string,
  args: string,
  flags: string[],
  positional?: string
): CommandSpec {
  return {
    path: ['gitea', ...operation.split(' ')],
    summary,
    usage: `orca gitea ${operation} ${args} --repo <owner/repo> [--json]`,
    allowedFlags: [...CLI_GLOBAL_FLAGS, 'repo', ...flags, ...(positional ? [positional] : [])],
    positionalArgs: positional ? [positional] : [],
    notes: [
      'Uses ORCA_GITEA_API_BASE_URL or Orca Settings and ORCA_GITEA_TOKEN on the runtime host.'
    ]
  }
}

export const GITEA_COMMAND_SPECS: CommandSpec[] = [
  ...(['pr', 'issue'] as const).flatMap((kind) => [
    command(
      `${kind} list`,
      kind === 'pr' ? 'List pull requests' : 'List issues',
      '[--state open|closed|all] [--page <n>] [--limit <n>]',
      ['state', 'page', 'limit']
    ),
    command(
      `${kind} view`,
      kind === 'pr' ? 'Read a pull request' : 'Read an issue',
      '<number>',
      [],
      'number'
    ),
    command(
      `${kind} comment`,
      kind === 'pr' ? 'Comment on a pull request' : 'Comment on an issue',
      '<number> (--body <text> | --body-file <path|->)',
      ['body', 'body-file'],
      'number'
    )
  ]),
  command(
    'pr create',
    'Create a pull request',
    '--head <branch> --base <branch> --title <text> [--body <text> | --body-file <path|->]',
    ['head', 'base', 'title', 'body', 'body-file']
  ),
  command('pr checks', 'Read CI status for the pull request head', '<number>', [], 'number'),
  command('status', 'Read combined CI status for a commit', '<sha>', [], 'sha')
]

export const GITEA_FLAG_HELP: Record<string, string> = {
  repo: '--repo <owner/repo>    Repository on the configured Gitea server',
  number: '--number <n>           Issue or pull request number (also positional)',
  sha: '--sha <sha>            Commit SHA (also positional)',
  head: '--head <branch>        Source branch',
  base: '--base <branch>        Target branch',
  title: '--title <text>         Pull request title',
  state: '--state <state>        open (default), closed or all',
  limit: '--limit <n>            Items per page (default 20, maximum 50)',
  page: '--page <n>             Page number (default 1)',
  body: '--body <text>          Pull request description or comment',
  'body-file': '--body-file <path|->   Read body from a file or stdin'
}
