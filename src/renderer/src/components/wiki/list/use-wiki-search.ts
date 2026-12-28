import { useCallback, useEffect, useRef, useState } from 'react'
import type { GitWikiSearchResult } from '../../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { searchWikis } from '@/runtime/git-sources/wiki-client'

const PAUSE_MS = 300
const MAX_QUERY_CHARS = 4_000

type Answer = { key: string; result: GitWikiSearchResult | null }

export type WikiSearch = {
  answer: Answer | null
  pending: boolean
  searchNow: () => void
}

/** Korean input stays in composition until the field loses focus or the last letter is committed. */
export function useWikiSearch(
  target: RuntimeClientTarget,
  typed: string,
  version: string
): WikiSearch {
  const query = typed.trim().slice(0, MAX_QUERY_CHARS)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [retry, setRetry] = useState(0)
  const key = JSON.stringify([version, typed, retry])
  const ask = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!query) {
      return
    }
    let current = true
    const settle = (result: GitWikiSearchResult | null): void => {
      if (current) {
        setAnswer({ key, result })
      }
    }
    const run = (): void => {
      clearTimeout(timer)
      ask.current = null
      void searchWikis(target, query).then(settle, () => settle(null))
    }
    const timer = setTimeout(run, PAUSE_MS)
    ask.current = run
    return () => {
      current = false
      clearTimeout(timer)
      ask.current = null
    }
  }, [key, query, target])

  return {
    answer: query && answer?.key === key ? answer : null,
    pending: query !== '' && answer?.key !== key,
    searchNow: useCallback(() => {
      if (ask.current) {
        ask.current()
      } else if (answer?.key === key && answer.result === null) {
        setAnswer(null)
        setRetry((value) => value + 1)
      }
    }, [answer, key])
  }
}
