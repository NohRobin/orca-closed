import { useEffect } from 'react'
import { useAppStore } from '@/store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getLocalPreflightContext } from '@/runtime/hosts/preflight/local-preflight-context'

import { deriveIntegrationConnectionStatus } from './use-integration-connection-status'
import type { FeatureWallWorkflow } from '../../../../../../shared/feature-education/explore/feature-wall-workflows'
import { localPreflightContextKey } from '../../../../runtime/hosts/preflight/local-preflight-context-key'
import { appStoreActions } from '@/store/actions'

export type FeatureWallTaskSourcePresentation = {
  workflow: FeatureWallWorkflow
  hasConnectedTaskSource: boolean
  // Hide disconnected setup until provider checks settle to prevent flashes for connected users.
  isCheckingTaskSources: boolean
}

export function useFeatureWallTaskSourcePresentation(
  isOpen: boolean,
  selected: FeatureWallWorkflow
): FeatureWallTaskSourcePresentation {
  const preflightStatus = useAppStoreKey('preflightStatus')
  const preflightStatusChecked = useAppStoreKey('preflightStatusChecked')
  const preflightStatusContextKey = useAppStoreKey('preflightStatusContextKey')
  const preflightStatusError = useAppStoreKey('preflightStatusError')
  const preflightStatusLoading = useAppStoreKey('preflightStatusLoading')
  const refreshPreflightStatus = appStoreActions.refreshPreflightStatus

  const expectedPreflightContextKey = useAppStore((s) =>
    localPreflightContextKey(getLocalPreflightContext(s))
  )
  const preflightStatusCurrent = preflightStatusContextKey === expectedPreflightContextKey

  useEffect(() => {
    if (!isOpen) {
      return
    }
    // Refresh connection facts before choosing setup-oriented tour copy.
    if (!preflightStatusCurrent || !preflightStatusChecked) {
      void refreshPreflightStatus()
    }
  }, [
    expectedPreflightContextKey,
    isOpen,
    preflightStatusContextKey,
    preflightStatusCurrent,
    preflightStatusChecked,
    refreshPreflightStatus
  ])

  const taskSourceStatus = deriveIntegrationConnectionStatus({
    preflightStatus,
    preflightStatusChecked,
    preflightStatusContextKey,
    preflightStatusError,
    preflightStatusLoading,
    expectedPreflightContextKey
  })

  return {
    workflow: selected,
    hasConnectedTaskSource: taskSourceStatus.connected,
    isCheckingTaskSources: taskSourceStatus.checking
  }
}
