import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { GitWikiListed } from '../../../../shared/git-sources/git-wiki'

/** Says how many pages the downloads had no room for, and why. */
export function WikiLeftOutNote({
  wikis,
  searching
}: {
  wikis: readonly Pick<GitWikiListed, 'leftOutPages' | 'leftOutOversized'>[]
  searching: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const short = wikis.filter(({ leftOutPages }) => leftOutPages)
  if (short.length === 0) {
    return null
  }
  const total = short.reduce((sum, wiki) => sum + (wiki.leftOutPages ?? 0), 0)
  const oversized = short.reduce((sum, wiki) => sum + (wiki.leftOutOversized ?? 0), 0)
  // An older download or host doesn't tell the reasons apart.
  const reasonsKnown = short.every(({ leftOutOversized }) => leftOutOversized !== undefined)
  return (
    <p className="px-4 py-2 text-xs text-muted-foreground">
      {t(
        'wiki.leftOut',
        '{{total}} pages were too many or too large to download. Settings lists them.',
        { total }
      )}
      {reasonsKnown
        ? ` ${t(
            'wiki.leftOutReasons',
            '(Page over 1 MB: {{oversized}}, past the limit for the whole wiki: {{overLimit}})',
            { oversized, overLimit: total - oversized }
          )}`
        : ''}
      {searching ? ` ${t('wiki.leftOutSearch', 'Searches don’t cover these pages.')}` : ''}
    </p>
  )
}
