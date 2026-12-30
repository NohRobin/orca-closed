import { useEffect, useRef, useState } from 'react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { gitSourceFailure, reviewGitSourceItem } from '@/runtime/git-sources/git-sources-client'
import type {
  GitSourceFileReview,
  GitSourceItem
} from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { gitSourceErrorText } from './git-source-words'

/** Every line an item would change, or why it couldn't be read. */
export type GitSourceItemDetail = { files: GitSourceFileReview[] } | { error: string }

/** Reads each item once, by the token of the content it lists. */
export function useGitSourceItemDetails(
  target: RuntimeClientTarget,
  sourceId: string,
  items: readonly GitSourceItem[],
  /** The content is no longer the one listed, so the list must be read again. */
  onStale: () => unknown
): ReadonlyMap<string, GitSourceItemDetail> {
  const t = useTranslate()
  const mountedRef = useMountedRef()
  const asked = useRef(new Set<string>())
  /** One at a time, as the host answers them. */
  const reading = useRef(Promise.resolve())
  const [details, setDetails] = useState<ReadonlyMap<string, GitSourceItemDetail>>(new Map())

  useEffect(() => {
    const read = async (item: GitSourceItem): Promise<void> => {
      if (!mountedRef.current) {
        return
      }
      const detail = await reviewGitSourceItem(target, sourceId, item).then(
        ({ token, files }) => (token === item.token ? { files } : null),
        (caught: unknown) => ({ error: gitSourceErrorText(gitSourceFailure(caught), t) })
      )
      if (!mountedRef.current) {
        return
      }
      if (detail) {
        setDetails((current) => new Map(current).set(item.token, detail))
      } else {
        asked.current.delete(item.token)
        onStale()
      }
    }
    for (const item of items) {
      if (!asked.current.has(item.token)) {
        asked.current.add(item.token)
        reading.current = reading.current.then(() => read(item))
      }
    }
  }, [items, mountedRef, onStale, sourceId, t, target])

  return details
}
