import { useEffect, useMemo, useState } from 'react'
import type { WikiPageRef } from '../wiki-place'
import { wikiFolderKeys } from './wiki-tree'

/** Open tree folders: those of every page shown so far, except the ones the reader closed. */
export function useWikiFolders(page: WikiPageRef | null) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map())
  useEffect(() => {
    if (page) {
      setOpened((previous) => new Set([...previous, ...wikiFolderKeys(page)]))
    }
  }, [page])
  const folders = useMemo(() => {
    const next = new Set(opened)
    for (const [key, expanded] of overrides) {
      if (expanded) {
        next.add(key)
      } else {
        next.delete(key)
      }
    }
    return next
  }, [opened, overrides])
  const toggle = (key: string): void =>
    setOverrides((previous) => new Map(previous).set(key, !folders.has(key)))
  return { folders, toggle }
}
