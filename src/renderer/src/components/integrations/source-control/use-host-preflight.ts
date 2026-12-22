import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  getRuntimeEnvironmentRevision,
  onRuntimeEnvironmentRevisionsPublished
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'

import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { isConnectedRuntimeHostState } from '../../../../../shared/remote-runtime/host-status/runtime-host-connection-state'

import { getLocalExecutionHostLabel } from '../../../../../shared/execution-host/execution-host'

import { useScopeServerName } from '../../provider-accounts/use-provider-host-scope'
import type { SettingsHostScope } from '../../settings/host-scope/settings-host-scope'

const LOCAL_HOST_KEY = 'local'

type HostRead<Status> =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; status: Status }

type ShownRead<Status> = { hostKey: string; read: HostRead<Status> } | null

export type PreflightAdapter<Status> = {
  refreshOnReconnect: boolean
  notConnected: Status
  readStatus: (
    target: RuntimeClientTarget,
    leaving: AbortSignal,
    fresh?: boolean
  ) => Promise<Status>
  hostUnreachable: (t: Translate, host: string) => string
}

export function useHostPreflight<Status>(
  hostScope: SettingsHostScope,
  adapter: PreflightAdapter<Status>
) {
  const t = useTranslate()
  const { target, available } = hostScope
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const readPairingRevision = () =>
    environmentId ? getRuntimeEnvironmentRevision(environmentId) : undefined
  // Include pairing revision in hostKey so a same-id re-pair drops stale rows, closes dialogs, and re-reads.
  const pairingRevision = useSyncExternalStore(
    onRuntimeEnvironmentRevisionsPublished,
    readPairingRevision,
    readPairingRevision
  )
  const connectionEpoch = useRuntimeHostStatusSelector(
    adapter.refreshOnReconnect ? environmentId : null,
    (entry) =>
      entry?.connectionGeneration || entry?.hostContactEpoch
        ? `${entry.connectionGeneration ?? 0}:${entry.hostContactEpoch ?? 0}`
        : undefined
  )
  const hostKey = environmentId
    ? `${environmentId}@${pairingRevision ?? ''}${connectionEpoch ? `/${connectionEpoch}` : ''}`
    : LOCAL_HOST_KEY
  const serverName = useScopeServerName(target)
  const hostLabel = serverName ?? getLocalExecutionHostLabel()
  const hostConnected = useRuntimeHostStatusSelector(environmentId, (entry) =>
    environmentId ? isConnectedRuntimeHostState(runtimeHostConnectionStateForEntry(entry)) : true
  )
  // Losing contact hides the previous answer before a reconnect can replace it.
  const [contact, setContact] = useState({ hostKey, connected: hostConnected, lost: false })
  if (contact.hostKey !== hostKey) {
    setContact({ hostKey, connected: hostConnected, lost: false })
  } else if (contact.connected !== hostConnected) {
    setContact({ hostKey, connected: hostConnected, lost: !hostConnected })
  }
  const [read, setRead] = useState<ShownRead<Status>>(null)
  // Same fence as the host-setting hook's `generation`: `issued` numbers each status read so only
  // the latest is shown; `visit` drops every answer for a host the card has left.
  const issued = useRef(0)
  const visit = useRef(0)
  const left = useRef(new AbortController())
  // Reads and changes of this visit still out; a read never starts beside either.
  const [, setOut] = useState(0)
  const outNow = useRef(0)
  const track = (delta: number): void => {
    outNow.current += delta
    setOut(outNow.current)
  }
  const readStatus = (fresh = false): Promise<void> => {
    const read = ++issued.current
    const startedVisit = visit.current
    const settle = (next: HostRead<Status>): void => {
      if (startedVisit !== visit.current) {
        return
      }
      track(-1)
      if (read === issued.current) {
        setRead({ hostKey, read: next })
      }
    }
    track(1)
    return adapter.readStatus(target, left.current.signal, fresh).then(
      (status) => settle({ state: 'ready', status }),
      () => settle({ state: 'error' })
    )
  }
  const opened = useRef<string | null>(null)
  const activeKey = useRef<string | null>(null)
  useLayoutEffect(() => {
    activeKey.current = available ? hostKey : null
    const leaving = new AbortController()
    left.current = leaving
    outNow.current = 0
    setOut(0)
    // Leaving the host (or the page) drops every answer still on its way: no update, no re-read.
    return () => {
      activeKey.current = null
      visit.current += 1
      leaving.abort()
      // A remount of the same host (React re-running effects) must read again: its first read is dropped.
      opened.current = null
    }
  }, [hostKey, available])
  useEffect(() => {
    if (available && opened.current !== hostKey) {
      opened.current = hostKey
      readStatus()
    }
    if (!available) {
      opened.current = null
    }
  })

  const shown: HostRead<Status> = read?.hostKey === hostKey ? read.read : { state: 'loading' }
  const unreachable = !available || shown.state === 'error' || (contact.lost && !hostConnected)
  return {
    status: shown.state === 'ready' && !unreachable ? shown.status : adapter.notConnected,
    unreachableNote: !available
      ? t(
          'auto.components.settings.SettingsHostScopePicker.unavailableNotice',
          'This server is no longer saved, so nothing can be shown for it. Choose another host at the top of Settings.'
        )
      : unreachable
        ? adapter.hostUnreachable(t, hostLabel)
        : null,
    recheck: (options?: { supersedePending: boolean }) => {
      const busy = outNow.current > 0 && !options?.supersedePending
      if (!available || activeKey.current !== hostKey || busy) {
        return
      }
      setRead(null)
      void readStatus(true)
    }
  }
}
