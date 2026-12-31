import { useCallback, useEffect, useState } from 'react'
import { FIRST_DOWNLOAD_POLL_MS, refreshGitSource } from '@/runtime/git-sources/git-sources-client'
import { listWikis, readWikiPage } from '@/runtime/git-sources/wiki-client'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import type { GitWikiListed, GitWikiPageView } from '../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { wikiPlaceKey, type WikiPageRef } from './wiki-place'

/** `linkRequest` is a chat link's click: a panel left open may hold a list older than the page it asks for. */
export function useWikiLibrary(target: RuntimeClientTarget, linkRequest?: number) {
  const [wikis, setWikis] = useState<GitWikiListed[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'failed' | 'unsupported' | null>(null)
  const reload = useCallback(async () => {
    try {
      setWikis(await listWikis(target))
      setError(null)
      return true
    } catch (failure) {
      setError(
        failure instanceof RuntimeRpcCallError && failure.code === 'method_not_found'
          ? 'unsupported'
          : 'failed'
      )
      return false
    }
  }, [target])
  useEffect(() => {
    void reload()
  }, [linkRequest, reload])

  const downloading =
    wikis?.some(({ refreshedAt, error: failed }) => !refreshedAt && !failed) ?? false
  useEffect(() => {
    if (!downloading) {
      return undefined
    }
    const timer = window.setTimeout(() => void reload(), FIRST_DOWNLOAD_POLL_MS)
    return () => window.clearTimeout(timer)
  }, [downloading, reload, wikis])

  const refresh = async (): Promise<void> => {
    setBusy(true)
    const result = await Promise.allSettled(
      (wikis ?? []).map(({ id }) => refreshGitSource(target, id))
    )
    if ((await reload()) && result.some(({ status }) => status === 'rejected')) {
      setError('failed')
    }
    setBusy(false)
  }
  return { wikis, error, busy, downloading, refresh, reload }
}

export function useWikiDocument(
  target: RuntimeClientTarget,
  page: WikiPageRef | null,
  version: string | undefined,
  reload: () => Promise<boolean>
) {
  const [loaded, setLoaded] = useState<{ key: string; view: GitWikiPageView } | null>(null)
  const [errorKey, setErrorKey] = useState('')
  const [attempt, setAttempt] = useState(0)
  const key = page && wikiPlaceKey(page)
  const id = page?.id
  const path = page?.path
  useEffect(() => {
    if (!id || !path || !version || !key) {
      return
    }
    let current = true
    void readWikiPage(target, id, path).then(
      async (view) => {
        if (!current) {
          return
        }
        if (view.version !== version) {
          await reload()
          return
        }
        setLoaded({ key, view })
        setErrorKey('')
      },
      () => {
        if (current) {
          setErrorKey(key)
        }
      }
    )
    return () => {
      current = false
    }
  }, [attempt, id, key, path, reload, target, version])
  const retry = (): void => {
    setErrorKey('')
    setAttempt((value) => value + 1)
  }
  return { view: loaded?.key === key ? loaded.view : null, failed: errorKey === key, retry }
}
