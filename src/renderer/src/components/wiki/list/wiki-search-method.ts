import type { Translate } from '@/i18n/use-translate'
import type { GitWikiSearchResult } from '../../../../../shared/git-sources/git-wiki'

/** How the search went, and why it went by keywords when a search by meaning is what's wanted. */
export function wikiSearchMethodText(
  { method, reason }: GitWikiSearchResult,
  t: Translate
): string {
  if (method === 'semantic') {
    return t('wiki.search.method.meaning', 'By meaning · closest first')
  }
  if (!reason) {
    return t('wiki.search.method.keyword', 'By keyword')
  }
  if (reason.code === 'not-set') {
    return t('wiki.search.method.notSet', 'By keyword · search by meaning isn’t set up')
  }
  if (reason.code === 'indexing') {
    return 'total' in reason && reason.total
      ? t('wiki.search.method.indexingCount', 'By keyword · indexing {{done}} of {{total}}', {
          done: reason.done ?? 0,
          total: reason.total
        })
      : t('wiki.search.method.indexing', 'By keyword · still indexing')
  }
  switch (reason.code) {
    case 'network':
    case 'timeout':
    case 'server':
    case 'busy':
      return t('wiki.search.method.unavailable', 'By keyword · the model server didn’t answer')
    default:
      return t('wiki.search.method.settings', 'By keyword · check the model server settings')
  }
}

/** Whether the settings are where the user can do something about it. */
export const wikiSearchNeedsSettings = ({ reason }: GitWikiSearchResult): boolean =>
  reason !== undefined &&
  !['indexing', 'network', 'timeout', 'server', 'busy'].includes(reason.code)
