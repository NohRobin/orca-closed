import React, { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { GitSourceReviewDialog } from '@/components/settings/git-sources/GitSourceReviewDialog'
import {
  gitSourceErrorText,
  gitSourcePendingText,
  isPendingGitSourceItem
} from '@/components/settings/git-sources/git-source-words'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { SKILLS_PAGE_COLUMN } from '../catalog/skills-page-column'
import type { TeamSkillChanges } from './use-team-skill-changes'

/** What the team repositories have for this host that isn't installed yet, and why one couldn't say. */
export function TeamRepositoriesBand({
  team
}: {
  team: TeamSkillChanges
}): React.JSX.Element | null {
  const t = useTranslate()
  const [reviewing, setReviewing] = useState<string | null>(null)
  const { target, sources, error, busy, refreshing, checked, hidden } = team
  if (!target) {
    return null
  }
  const reviewed = sources?.find(({ id }) => id === reviewing)
  const rows = (sources ?? []).filter(
    ({ items, repository }) => repository.error || items.some(isPendingGitSourceItem)
  )
  const outcome =
    !checked || refreshing || error || !sources || rows.length > 0
      ? null
      : sources.length > 0
        ? t('settings.gitSources.pending.none', 'Team repositories have no changes to install.')
        : t(
            'settings.gitSources.pending.noSources',
            'No team repository is added, so only the skills on this computer were read again.'
          )
  return (
    <>
      {!hidden && (error || outcome || rows.length > 0) ? (
        <div className="shrink-0 border-b border-border bg-muted/40">
          <div className={cn(SKILLS_PAGE_COLUMN, 'flex items-start gap-2 py-2')} role="status">
            <ul className="min-w-0 flex-1 space-y-1.5 text-xs text-muted-foreground">
              {error ? <li className="text-destructive">{error}</li> : null}
              {outcome ? <li className="leading-6">{outcome}</li> : null}
              {rows.map(({ id, name, items, repository }) => {
                const pending = gitSourcePendingText(items, t)
                return (
                  <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <p className="break-words">
                        <span className="font-medium text-foreground">{name}</span>
                        {pending ? ` · ${pending}` : ''}
                      </p>
                      {repository.error ? (
                        <p className="break-words text-status-warning-text">
                          {gitSourceErrorText(repository.error, t)}
                        </p>
                      ) : null}
                    </div>
                    {pending ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        disabled={refreshing || busy.has(id)}
                        aria-label={t(
                          'settings.gitSources.review.title',
                          'Review changes from {{name}}',
                          { name }
                        )}
                        onClick={() => setReviewing(id)}
                      >
                        {t('settings.gitSources.pending.review', 'Review changes')}
                      </Button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={team.hide}
              aria-label={t('settings.gitSources.pending.hide', 'Hide until the next refresh')}
            >
              <X />
            </Button>
          </div>
        </div>
      ) : null}
      {reviewed?.items.some(isPendingGitSourceItem) ? (
        <GitSourceReviewDialog
          target={target}
          source={reviewed}
          busy={busy.has(reviewed.id)}
          onApply={(items) => void team.apply(reviewed.id, items, () => setReviewing(null))}
          onStale={() => void team.load()}
          onClose={() => setReviewing(null)}
        />
      ) : null}
    </>
  )
}
