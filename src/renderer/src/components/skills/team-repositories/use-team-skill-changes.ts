import { useRef, useState } from 'react'
import { useGitSources } from '@/components/settings/git-sources/use-git-sources'
import type { GitSourceView } from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const givesSkillsOrServers = ({ parts }: GitSourceView): boolean => parts.skills || parts.mcp

/** The host's repositories that skills or MCP servers come from, for the Skills page's refresh. */
export function useTeamSkillChanges(target: RuntimeClientTarget | null) {
  const { sources, error, busy, isShown, load, refresh, apply } = useGitSources(target)
  const [running, setRunning] = useState<RuntimeClientTarget | null>(null)
  /** Set at once, where `running` waits for a render that a second press can come before. */
  const asked = useRef<RuntimeClientTarget | null>(null)
  const [hidden, setHidden] = useState(false)
  /** The host whose repositories a refresh here has asked. */
  const [checked, setChecked] = useState<RuntimeClientTarget | null>(null)

  const download = async (): Promise<boolean> => {
    setRunning(target)
    setHidden(false)
    const listed = (await load())?.filter(givesSkillsOrServers) ?? []
    await Promise.all(listed.map(({ id }) => refresh(id)))
    if (!isShown()) {
      return false
    }
    setRunning(null)
    setChecked(target)
    return listed.length > 0
  }

  /** Downloads and compares; true when it did and the page still shows this host. Null while the
   *  last one runs. */
  const refreshAll = (): Promise<boolean> | null => {
    if (!target) {
      return Promise.resolve(false)
    }
    if (asked.current === target) {
      return null
    }
    asked.current = target
    return download().finally(() => {
      if (asked.current === target) {
        asked.current = null
      }
    })
  }

  return {
    target,
    sources: sources?.filter(givesSkillsOrServers) ?? null,
    error,
    busy,
    load,
    apply,
    refresh: refreshAll,
    refreshing: target !== null && running === target,
    checked: target !== null && checked === target,
    hidden,
    hide: () => setHidden(true)
  }
}

export type TeamSkillChanges = ReturnType<typeof useTeamSkillChanges>
