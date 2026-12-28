import { useEffect, useMemo, useState } from 'react'
import { readWikiGraph, readWikiRelations } from '@/runtime/git-sources/wiki-client'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import type { GitWikiListed, WikiGraph } from '../../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { layoutWikiMap } from './wiki-map-layout'
import { groupMapRelations, type MapRelationship } from './wiki-map-relations'

/** Keeps the last map on screen until a refreshed wiki's own is ready. */
export function useWikiGraph(
  target: RuntimeClientTarget,
  wiki: GitWikiListed | undefined,
  reload: () => Promise<boolean>
) {
  const [loaded, setLoaded] = useState<{ wiki: GitWikiListed; graph: WikiGraph } | null>(null)
  const [error, setError] = useState<'failed' | 'unsupported' | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!wiki?.version) {
      return
    }
    let current = true
    void readWikiGraph(target, wiki.id, wiki.version).then(
      async (graph) => {
        if (!current) {
          return
        }
        if (graph) {
          setLoaded({ wiki, graph })
          setError(null)
        } else {
          await reload()
        }
      },
      (failure: unknown) => {
        if (current) {
          setError(
            failure instanceof RuntimeRpcCallError && failure.code === 'method_not_found'
              ? 'unsupported'
              : 'failed'
          )
        }
      }
    )
    return () => {
      current = false
    }
  }, [attempt, reload, target, wiki])
  const shown = loaded && loaded.wiki.id === wiki?.id ? loaded : null
  const layout = useMemo(() => shown && layoutWikiMap(shown.wiki.pages, shown.graph), [shown])
  return {
    layout,
    version: shown?.wiki.version,
    linkCount: shown?.graph.linkCount ?? 0,
    error,
    retry: () => {
      setError(null)
      setAttempt((value) => value + 1)
    }
  }
}

const NO_ROWS: MapRelationship[] = []

export function useWikiMapRelations(
  target: RuntimeClientTarget,
  id: string,
  version: string | undefined,
  path: string | null,
  includeSimilar: boolean,
  reload: () => Promise<boolean>
) {
  const [loaded, setLoaded] = useState<{
    path: string
    version: string
    similar: boolean
    rows: MapRelationship[]
  } | null>(null)
  const [failedKey, setFailedKey] = useState('')
  const key = `${version}/${path}/${includeSimilar}`
  useEffect(() => {
    if (!path || !version) {
      return
    }
    let current = true
    void readWikiRelations(target, id, version, path, includeSimilar).then(
      async (relations) => {
        if (!current) {
          return
        }
        if (relations) {
          const rows = groupMapRelations(relations)
          setLoaded({ path, version, similar: includeSimilar, rows })
          setFailedKey('')
        } else {
          await reload()
        }
      },
      () => {
        if (current) {
          setFailedKey(key)
        }
      }
    )
    return () => {
      current = false
    }
  }, [id, includeSimilar, key, path, reload, target, version])
  const shown = loaded && loaded.path === path ? loaded : null
  const failed = failedKey === key
  const rows = useMemo(
    () =>
      !shown || failed
        ? NO_ROWS
        : includeSimilar
          ? shown.rows
          : shown.rows.filter((row) => row.outgoing || row.incoming),
    [failed, includeSimilar, shown]
  )
  return {
    rows,
    failed,
    pending: Boolean(path && version) && !failed && !shown,
    estimated: includeSimilar && Boolean(shown?.similar) && shown?.version === version
  }
}
