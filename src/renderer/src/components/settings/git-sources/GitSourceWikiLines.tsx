import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { GitSourceWikiState } from '../../../../../shared/git-sources/git-sources'
import { gitSourceErrorText, gitSourceLeftOutText, gitSourceReasonText } from './git-source-words'

const MUTED = 'text-xs text-muted-foreground'

/** A repository's wiki on its row: how many pages agents can search, and the last refresh of them. */
export function GitSourceWikiLines({
  wiki,
  docs,
  only = false,
  when
}: {
  wiki: GitSourceWikiState
  /** The pages are the repository's own files. */
  docs: boolean
  /** Nothing else of the repository is used, so no other line tells how to sign in. */
  only?: boolean
  when: (iso: string) => string
}): React.JSX.Element {
  const t = useTranslate()
  const { changes, error, leftOut, refreshedAt, skillProblem } = wiki
  const changedPages = changes
    ? [
        { sign: '+', pages: changes.added },
        { sign: '~', pages: changes.changed },
        { sign: '−', pages: changes.removed }
      ].flatMap(({ sign, pages }) => pages.names.map((name) => `${sign} ${name}`))
    : []
  const state = {
    pages: wiki.pageCount,
    when: refreshedAt ? when(refreshedAt) : '',
    added: changes?.added.count ?? 0,
    changed: changes?.changed.count ?? 0,
    removed: changes?.removed.count ?? 0
  }
  const unlisted = leftOut ? leftOut.pages + leftOut.images - leftOut.files.length : 0
  return (
    <>
      {refreshedAt ? (
        <p className={MUTED} title={changedPages.join('\n') || undefined}>
          {docs
            ? t(
                'settings.gitSources.docs.state',
                'Documents: {{pages}} pages · last refreshed {{when}} · added {{added}}, updated {{changed}}, removed {{removed}}',
                state
              )
            : t(
                'settings.gitSources.wiki.state',
                'Wiki: {{pages}} pages · last refreshed {{when}} · added {{added}}, updated {{changed}}, removed {{removed}}',
                state
              )}
        </p>
      ) : null}
      {leftOut ? (
        <details className="text-xs text-status-warning-text">
          <summary className="cursor-pointer">
            {t(
              'settings.gitSources.leftOut.summary',
              'Left out: {{pages}} pages, {{images}} images',
              { pages: leftOut.pages, images: leftOut.images }
            )}
          </summary>
          {leftOut.pages > 0 && leftOut.oversizedPages !== undefined ? (
            <p className={cn(MUTED, 'mt-1')}>
              {t(
                'settings.gitSources.leftOut.reasons',
                'Pages over 1 MB: {{oversized}} · pages past the limit for all of them: {{overLimit}}. Orca keeps Home or README first, then pages from the top folders down.',
                {
                  oversized: leftOut.oversizedPages,
                  overLimit: leftOut.pages - leftOut.oversizedPages
                }
              )}
            </p>
          ) : null}
          <p className={cn(MUTED, 'mt-1')}>
            {t(
              'settings.gitSources.leftOut.limits',
              'Orca keeps up to 2,000 pages (1 MB each, 20 MB in all) and 1,000 images (5 MB each, 64 MB in all). Open the rest in Gitea.'
            )}
          </p>
          <ul className={cn(MUTED, 'max-h-48 overflow-y-auto scrollbar-sleek')}>
            {leftOut.files.map((file) => (
              <li key={file.path} className="break-all">
                {file.path} · {gitSourceLeftOutText(file, t)}
              </li>
            ))}
          </ul>
          {unlisted > 0 ? (
            <p className={MUTED}>
              {t('settings.gitSources.leftOut.more', 'And {{total}} more', { total: unlisted })}
            </p>
          ) : null}
        </details>
      ) : null}
      {error ? (
        <p className={refreshedAt ? 'text-xs text-destructive' : MUTED}>
          {error.code === 'access' && !refreshedAt && !docs && !only
            ? t(
                'settings.gitSources.wiki.none',
                'Wiki: none found, or the Git server refused access to it.'
              )
            : docs
              ? gitSourceErrorText(error, t)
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
