import React, { useMemo } from 'react'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { WikiReader } from './WikiReader'

export default function WikiPage(): React.JSX.Element {
  const citation = useAppStoreKey('wikiCitationNavigation') ?? undefined
  const selectedHost = useAppStoreFields(
    ['settings'],
    ({ settings }) => settings?.activeRuntimeEnvironmentId ?? null
  )
  const host = citation ? citation.environmentId : selectedHost
  const target = useMemo(() => runtimeTargetForOwnerEnvironment(host), [host])
  return (
    <WikiReader
      key={JSON.stringify([host, citation?.id, citation?.path])}
      host={host}
      target={target}
      citation={citation}
    />
  )
}
