import { useCallback, useState } from 'react'

/** Counts the reader's own turn toggles, which may resume following. Find unfolds turns too, but
 *  must keep its history hold, so it goes uncounted. */
export function useNativeChatTurnToggle(
  toggle: (turnKey: string) => void
): [toggleRevision: number, onToggle: (turnKey: string) => void] {
  const [revision, setRevision] = useState(0)
  const onToggle = useCallback(
    (turnKey: string) => {
      toggle(turnKey)
      setRevision((current) => current + 1)
    },
    [toggle]
  )
  return [revision, onToggle]
}
