import type { Translate } from '@/i18n/use-translate'
import type {
  GitSourceApplyResult,
  GitSourceErrorCode,
  GitSourceItem,
  GitSourceItemReason,
  GitSourceLeftOut,
  GitSourceOutcome
} from '../../../../../shared/git-sources/git-sources'

export function gitSourceErrorText(
  { code, detail }: { code: GitSourceErrorCode; detail: string },
  t: Translate
): string {
  switch (code) {
    case 'url-invalid':
      return t(
        'settings.gitSources.error.urlInvalid',
        'Enter a repository’s full address, such as http://git.example.internal/team/agents or git@git.example.internal:team/agents.git.'
      )
    case 'url-credentials':
      return t(
        'settings.gitSources.error.urlCredentials',
        'Remove the user name, password or token from the address. Orca signs in with this computer’s Git credentials or SSH key.'
      )
    case 'ref-invalid':
      return t('settings.gitSources.error.refInvalid', 'Check the branch or tag name.')
    case 'ref-missing':
      return t(
        'settings.gitSources.error.refMissing',
        'The repository has no branch or tag with this name.'
      )
    case 'docs-missing':
      return detail && detail !== code
        ? t(
            'settings.gitSources.error.docsMissing',
            'The branch has no Markdown files in “{{folder}}”. Check the folder’s path and its capital letters.',
            { folder: detail }
          )
        : t('settings.gitSources.error.noDocs', 'The branch has no Markdown files.')
    case 'external-address':
      return t(
        'settings.gitSources.error.externalAddress',
        '{{host}} isn’t recognized as a company network address, so Orca didn’t connect. If it is one, add the host name without its port to the ORCA_INTERNAL_MODEL_HOSTS environment variable and restart Orca.',
        { host: detail }
      )
    case 'already-registered':
      return t('settings.gitSources.error.alreadyRegistered', 'This repository is already added.')
    case 'not-registered':
      return t(
        'settings.gitSources.error.notRegistered',
        'This repository was removed. Reopen this page to see the current list.'
      )
    case 'access':
      return t(
        'settings.gitSources.error.access',
        'The Git server refused access, or the repository doesn’t exist. Check the address, then sign in to it once with git clone in a terminal and try again.'
      )
    case 'network':
      return t(
        'settings.gitSources.error.network',
        'Can’t connect to the Git server. Check the company network and the address.'
      )
    case 'too-large':
      return t(
        'settings.gitSources.error.tooLarge',
        'The repository is too large for Orca to read.'
      )
    case 'state-unreadable':
      return t(
        'settings.gitSources.error.stateUnreadable',
        'Orca can’t read its saved repository data. Nothing was changed.'
      )
    case 'failed':
      return t('settings.gitSources.error.failed', 'Couldn’t finish: {{detail}}', { detail })
  }
}

export function gitSourceReasonText(
  reason: GitSourceItemReason | 'stale' | 'partial',
  t: Translate
): string {
  switch (reason) {
    case 'edited':
      return t('settings.gitSources.reason.edited', 'You edited it, so Orca keeps your version')
    case 'edited-and-removed':
      return t(
        'settings.gitSources.reason.editedAndRemoved',
        'Deleted from the repository, but you edited it, so Orca keeps your version'
      )
    case 'name-taken':
      return t(
        'settings.gitSources.reason.nameTaken',
        'You already have one with this name, so Orca left yours as it is'
      )
    case 'link':
      return t('settings.gitSources.reason.link', 'It contains a symbolic link or a submodule')
    case 'unsafe-path':
      return t(
        'settings.gitSources.reason.unsafePath',
        'A file name can’t be used on every computer'
      )
    case 'too-large':
      return t(
        'settings.gitSources.reason.tooLarge',
        'It’s too large: 4 MB per file, 512 files and 32 MB in all'
      )
    case 'bad-name':
      return t(
        'settings.gitSources.reason.badName',
        'Use only lowercase letters, numbers and hyphens in the name'
      )
    case 'name-mismatch':
      return t(
        'settings.gitSources.reason.nameMismatch',
        'The folder name differs from the name in SKILL.md'
      )
    case 'no-skill-file':
      return t('settings.gitSources.reason.noSkillFile', 'The folder has no SKILL.md')
    case 'no-metadata':
      return t(
        'settings.gitSources.reason.noMetadata',
        'SKILL.md doesn’t start with a name and description'
      )
    case 'unreadable':
      return t(
        'settings.gitSources.reason.unreadable',
        'Orca can’t read it. Check that it’s valid JSON with an mcpServers object'
      )
    case 'bad-definition':
      return t(
        'settings.gitSources.reason.badDefinition',
        'Orca can’t run this server. Use a command with args and env, or an http address with headers'
      )
    case 'literal-secret':
      return t(
        'settings.gitSources.reason.literalSecret',
        'It has a password or token in it. Write the name of an environment variable instead, such as ${TEAM_TOKEN}, in env or headers'
      )
    case 'misplaced-variable':
      return t(
        'settings.gitSources.reason.misplacedVariable',
        'Environment variables work only as a whole value in env or headers, written as ${NAME}'
      )
    case 'external-address':
      return t(
        'settings.gitSources.reason.externalAddress',
        'Its address isn’t recognized as a company network address. If it is one, add the host name to ORCA_INTERNAL_MODEL_HOSTS'
      )
    case 'stale':
      return t('settings.gitSources.reason.stale', 'It changed after your review. Review it again')
    case 'partial':
      return t('settings.gitSources.reason.partial', 'Only some agents got the change')
  }
}

export function gitSourceLeftOutText({ reason }: GitSourceLeftOut, t: Translate): string {
  switch (reason) {
    case 'file-size':
      return t('settings.gitSources.leftOut.fileSize', 'the file is too large')
    case 'limit':
      return t('settings.gitSources.leftOut.limit', 'more than fits in all')
    case 'format':
      return t('settings.gitSources.leftOut.format', 'not a picture Orca can show')
  }
}

export function gitSourceChangeText(change: GitSourceItem['change'], t: Translate): string {
  switch (change) {
    case 'add':
      return t('settings.gitSources.change.add', 'Add')
    case 'update':
      return t('settings.gitSources.change.update', 'Update')
    case 'remove':
      return t('settings.gitSources.change.remove', 'Remove')
    case 'current':
      return t('settings.gitSources.change.current', 'Up to date')
    case 'skipped':
      return t('settings.gitSources.change.skipped', 'Skipped')
    case 'invalid':
      return t('settings.gitSources.change.invalid', 'Can’t use')
  }
}

export function gitSourceKindText(kind: GitSourceItem['kind'], t: Translate): string {
  return kind === 'skill'
    ? t('settings.gitSources.kind.skill', 'Skill')
    : t('settings.gitSources.kind.mcp', 'MCP server')
}

export function gitSourceMissingEnvText(
  { missingEnv }: GitSourceItem,
  t: Translate
): string | null {
  return missingEnv
    ? t(
        'settings.gitSources.missingEnv',
        'Set {{names}} as an environment variable on this computer, then restart Orca.',
        { names: missingEnv.join(', ') }
      )
    : null
}

/** Korean owner and repository names as people write them, not percent-encoded. */
export function readableGitSourceUrl(url: string): string {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}

export const isPendingGitSourceItem = ({ change }: GitSourceItem): boolean =>
  change === 'add' || change === 'update' || change === 'remove'

/** What a repository has waiting for approval, by number. */
export function gitSourcePendingText(items: readonly GitSourceItem[], t: Translate): string {
  const pending = items.filter(isPendingGitSourceItem)
  const skills = (change: GitSourceItem['change']): number =>
    pending.filter((item) => item.kind === 'skill' && item.change === change).length
  const [added, updated, removed] = [skills('add'), skills('update'), skills('remove')]
  const servers = pending.filter(({ kind }) => kind === 'mcp').length
  return [
    added
      ? t('settings.gitSources.pending.added', '{{count}} new skills', {
          count: added,
          defaultValue_one: '{{count}} new skill'
        })
      : null,
    updated
      ? t('settings.gitSources.pending.updated', '{{count}} updated skills', {
          count: updated,
          defaultValue_one: '{{count}} updated skill'
        })
      : null,
    removed
      ? t('settings.gitSources.pending.removed', '{{count}} deleted skills', {
          count: removed,
          defaultValue_one: '{{count}} deleted skill'
        })
      : null,
    servers
      ? t('settings.gitSources.pending.servers', '{{count}} MCP server changes', {
          count: servers,
          defaultValue_one: '{{count}} MCP server change'
        })
      : null
  ]
    .filter(Boolean)
    .join(', ')
}

/** What the last apply did, with every outcome counted so a failure is never left out. */
export function gitSourceApplySummary(
  results: readonly GitSourceApplyResult[],
  t: Translate
): string {
  const count = (outcome: GitSourceOutcome): number =>
    results.filter((result) => result.outcome === outcome).length
  return t(
    'settings.gitSources.applied.summary',
    'Added {{added}}, updated {{updated}}, removed {{removed}}, skipped {{skipped}}, failed {{failed}}',
    {
      added: count('added'),
      updated: count('updated'),
      removed: count('removed'),
      skipped: count('skipped'),
      failed: count('failed')
    }
  )
}
