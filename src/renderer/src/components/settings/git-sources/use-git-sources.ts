import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { INSTALLED_AGENT_SKILLS_CHANGED_EVENT } from '@/hooks/skills/discovery/installed-agent-skills-change-event'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import {
  FIRST_DOWNLOAD_POLL_MS,
  applyGitSourceItems,
  gitSourceFailure,
  listGitSources,
  refreshGitSource
} from '@/runtime/git-sources/git-sources-client'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import {
  isFirstGitDownload,
  type GitSourceItem,
  type GitSourceView
} from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { gitSourceApplySummary, gitSourceErrorText } from './git-source-words'

type HostSources = {
  target: RuntimeClientTarget | null
  sources: GitSourceView[] | null
  removedDefaults: string[]
  error: string | null
  /** The host's Orca is too old to have team repositories. */
  unsupported: boolean
  busy: ReadonlySet<string>
}

const nothingOf = (target: RuntimeClientTarget | null): HostSources => ({
  target,
  sources: null,
  removedDefaults: [],
  error: null,
  unsupported: false,
  busy: new Set()
})

/** A host's team repositories and the work on them. `target` must be one object per host. */
export function useGitSources(target: RuntimeClientTarget | null) {
  const t = useTranslate()
  const mountedRef = useMountedRef()
  const latest = useRef(target)
  const [stored, setStored] = useState(() => nothingOf(target))
  const state = stored.target === target ? stored : nothingOf(target)

  const isShown = useCallback(
    (): boolean => mountedRef.current && latest.current === target,
    [mountedRef, target]
  )
  /** Late answers of a host no longer shown change nothing. */
  const update = useCallback(
    (change: (current: HostSources) => Partial<HostSources>): void => {
      if (!isShown()) {
        return
      }
      setStored((before) => {
        const current = before.target === target ? before : nothingOf(target)
        return { ...current, ...change(current) }
      })
    },
    [isShown, target]
  )

  const load = useCallback(async (): Promise<GitSourceView[] | null> => {
    if (!target) {
      return null
    }
    try {
      const { sources, removedDefaults = [] } = await listGitSources(target)
      update(() => ({ sources, removedDefaults, error: null }))
      return sources
    } catch (caught) {
      if (caught instanceof RuntimeRpcCallError && caught.code === 'method_not_found') {
        update(() => ({ unsupported: true }))
      } else {
        update(() => ({ error: gitSourceErrorText(gitSourceFailure(caught), t) }))
      }
      return null
    }
  }, [t, target, update])

  useEffect(() => {
    latest.current = target
    void load()
  }, [load, target])

  const { sources } = state
  useEffect(() => {
    if (sources?.some(isFirstGitDownload)) {
      const timer = window.setTimeout(() => void load(), FIRST_DOWNLOAD_POLL_MS)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [load, sources])

  const show = (changed: GitSourceView): void => {
    update(({ sources }) => ({
      sources: sources?.some(({ id }) => id === changed.id)
        ? sources.map((source) => (source.id === changed.id ? changed : source))
        : [...(sources ?? []), changed]
    }))
  }

  /** Runs one source's work with its buttons off; the outcome of the work is shown in its row. */
  const run = async (id: string, work: () => Promise<void>): Promise<void> => {
    update(({ busy }) => ({ busy: new Set([...busy, id]) }))
    try {
      await work()
    } catch (caught) {
      toast.error(gitSourceErrorText(gitSourceFailure(caught), t))
    }
    update(({ busy }) => ({ busy: new Set([...busy].filter((other) => other !== id)) }))
  }

  const refresh = (id: string): Promise<void> =>
    run(id, async () => {
      if (target) {
        show(await refreshGitSource(target, id))
      }
    })

  const apply = (id: string, items: GitSourceItem[], onApplied: () => void): Promise<void> =>
    run(id, async () => {
      if (!target) {
        return
      }
      const changed = await applyGitSourceItems(target, id, items)
      show(changed)
      onApplied()
      window.dispatchEvent(new Event(INSTALLED_AGENT_SKILLS_CHANGED_EVENT))
      const summary = gitSourceApplySummary(changed.lastApply?.results ?? [], t)
      if (changed.lastApply?.results.some(({ outcome }) => outcome === 'failed')) {
        toast.error(summary)
      } else {
        toast.success(summary)
      }
    })

  return { ...state, isShown, load, show, run, refresh, apply }
}
