import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { GitSourceWikiState } from '../../../../../shared/git-sources/git-sources'
import { gitSourceErrorText, gitSourceReasonText } from './git-source-words'

const MUTED = 'text-xs text-muted-foreground'

/** A repository's wiki on its row: how many pages agents can search, and the last refresh of them. */
export function GitSourceWikiLines({
  wiki,
  when
}: {
  wiki: GitSourceWikiState
  when: (iso: string) => string
}): React.JSX.Element {
  const t = useTranslate()
  const { changes, error, refreshedAt, skillProblem } = wiki
  const changedPages = changes
    ? [
        { sign: '+', pages: changes.added },
        { sign: '~', pages: changes.changed },
        { sign: '−', pages: changes.removed }
      ].flatMap(({ sign, pages }) => pages.names.map((name) => `${sign} ${name}`))
    : []
  return (
    <>
      {refreshedAt ? (
        <p className={MUTED} title={changedPages.join('\n') || undefined}>
          {t(
            'settings.gitSources.wiki.state',
            'Wiki: {{pages}} pages · last refreshed {{when}} · added {{added}}, updated {{changed}}, removed {{removed}}',
            {
              pages: wiki.pageCount,
              when: when(refreshedAt),
              added: changes?.added.count ?? 0,
              changed: changes?.changed.count ?? 0,
              removed: changes?.removed.count ?? 0
            }
          )}
        </p>
      ) : null}
      {error ? (
        <p className={refreshedAt ? 'text-xs text-destructive' : MUTED}>
          {error.code === 'access' && !refreshedAt
            ? t(
                'settings.gitSources.wiki.none',
                'Wiki: none found, or the Git server refused access to it.'
              )
            : t('settings.gitSources.wiki.failed', 'Wiki: {{reason}}', {
                reason: gitSourceErrorText(error, t)
              })}
          {refreshedAt
            ? ` ${t('settings.gitSources.keptCopy', 'The last downloaded copy stays in use.')}`
            : ''}
        </p>
      ) : null}
      {skillProblem ? (
        <p className="text-xs text-status-warning-text">
          {skillProblem === 'missing'
            ? t(
                'settings.gitSources.wiki.skillMissing',
                'Agents can’t search the wiki yet because the orca-wiki skill isn’t installed. Refresh to install it.'
              )
            : t('settings.gitSources.wiki.skillKept', 'orca-wiki skill: {{reason}}', {
                reason: gitSourceReasonText(skillProblem, t)
              })}
        </p>
      ) : null}
    </>
  )
}
