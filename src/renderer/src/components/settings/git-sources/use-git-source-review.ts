import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import type { GitSourceView } from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { isPendingGitSourceItem } from './git-source-words'

type Opened = { target: RuntimeClientTarget | null } & Pick<GitSourceView, 'id' | 'url' | 'ref'>

/** The source being reviewed. A review holds for the host and address it was opened on: with either
 *  changed, or nothing left to review, it closes rather than show the user something else to approve. */
export function useGitSourceReview(
  target: RuntimeClientTarget | null,
  sources: readonly GitSourceView[] | null
) {
  const t = useTranslate()
  const [review, setReview] = useState<Opened | 'ended' | null>(null)
  const opened = review === 'ended' ? null : review
  const reviewed = sources?.find(
    ({ id, url, ref, items }) =>
      opened?.target === target &&
      opened.id === id &&
      opened.url === url &&
      opened.ref === ref &&
      items.some(isPendingGitSourceItem)
  )
  // For good: the same address or host coming back must not reopen it by itself.
  if (opened && !reviewed) {
    setReview('ended')
  }

  useEffect(() => {
    if (review === 'ended') {
      toast.info(
        t(
          'settings.gitSources.review.ended',
          'The repository or its changes are no longer the ones you opened, so the review was closed. Review them again.'
        )
      )
    }
  }, [review, t])

  return {
    reviewed,
    openReview: ({ id, url, ref }: GitSourceView) => setReview({ target, id, url, ref }),
    endReview: () => setReview(null)
  }
}
