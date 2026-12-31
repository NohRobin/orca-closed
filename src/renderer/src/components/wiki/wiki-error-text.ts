import { gitSourceErrorText } from '@/components/settings/git-sources/git-source-words'
import type { Translate } from '@/i18n/use-translate'
import type { GitWikiListed } from '../../../../shared/git-sources/git-wiki'

/** What to say of a list that didn't load, or of a wiki in it that didn't refresh. */
export function wikiErrorText(
  error: 'failed' | 'unsupported' | null,
  listError: GitWikiListed['error'],
  t: Translate
): string | null {
  if (error) {
    return error === 'unsupported'
      ? t('wiki.oldHost', 'Update Orca on this host to open its wiki.')
      : t('wiki.list.failed', 'Couldn’t load the wiki.')
  }
  if (!listError) {
    return null
  }
  return listError.code && listError.code !== 'failed'
    ? gitSourceErrorText(listError, t)
    : t('wiki.refreshFailed', 'Couldn’t refresh the wiki.')
}
