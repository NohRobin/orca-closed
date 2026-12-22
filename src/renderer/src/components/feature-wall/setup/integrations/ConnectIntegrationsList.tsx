import { useMemo, useState } from 'react'

import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { GiteaIntegrationCard } from '@/components/integrations/source-control/token-source-control-integration-cards'

import { usePickedPreflightCardStatuses } from '@/components/integrations/source-control/source-control-preflight-card-status'

import {
  IntegrationCardGroup,
  IntegrationCardPresentationProvider
} from '@/components/integrations/presentation/integration-card-presentation'
import {
  resolveSettingsHostScope,
  type SettingsHostScope
} from '@/components/settings/host-scope/settings-host-scope'
import {
  SettingsHostScopePicker,
  shouldShowSettingsHostScopePicker
} from '@/components/settings/host-scope/SettingsHostScopePicker'
import { useIntegrationProviderStatusRefresh } from '@/runtime/hosts/observations/use-integration-provider-status-refresh'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const LOCAL_TARGET: RuntimeClientTarget = { kind: 'local' }

export function ConnectIntegrationsList({
  hostScope: providedHostScope,
  defaultHost = LOCAL_TARGET
}: {
  /** Provided by Settings > Setup guide so the list follows the page header's Host menu. */
  hostScope?: SettingsHostScope
  /** Seeds the Getting started Host menu when no page scope is passed. */
  defaultHost?: RuntimeClientTarget
} = {}): React.JSX.Element {
  const runtimeEnvironments = useAppStoreKey('runtimeEnvironments')
  const runtimeEnvironmentCatalogHydrated = useAppStoreKey('runtimeEnvironmentCatalogHydrated')
  const [hostChoice, setHostChoice] = useState<RuntimeClientTarget | null>(null)
  const isWebClient = isWebClientLocation()
  const defaultRuntimeEnvironmentId =
    defaultHost.kind === 'environment' ? defaultHost.environmentId : null
  const savedEnvironmentIdsKey = runtimeEnvironments.map((environment) => environment.id).join('\n')
  const localHostScope = useMemo(
    () =>
      resolveSettingsHostScope({
        choice: isWebClient ? null : hostChoice,
        defaultEnvironmentId: defaultRuntimeEnvironmentId,
        savedEnvironmentIds: savedEnvironmentIdsKey ? savedEnvironmentIdsKey.split('\n') : [],
        catalogHydrated: runtimeEnvironmentCatalogHydrated
      }),
    [
      defaultRuntimeEnvironmentId,
      hostChoice,
      isWebClient,
      runtimeEnvironmentCatalogHydrated,
      savedEnvironmentIdsKey
    ]
  )
  const activeHostScope = providedHostScope ?? localHostScope
  const showHostPicker =
    providedHostScope === undefined &&
    !isWebClient &&
    shouldShowSettingsHostScopePicker(activeHostScope, runtimeEnvironments)
  const cardHostScope = isWebClient ? undefined : activeHostScope
  const usesStorePreflight = useIntegrationProviderStatusRefresh(activeHostScope, cardHostScope)
  const pickedPreflight = usePickedPreflightCardStatuses(
    usesStorePreflight ? undefined : cardHostScope
  )
  const reviewCardProps = { hostScope: cardHostScope, pickedPreflight }
  return (
    <div className="space-y-2.5">
      {showHostPicker ? (
        <div className="flex justify-end">
          <SettingsHostScopePicker
            scope={activeHostScope}
            environments={runtimeEnvironments}
            onChoose={setHostChoice}
          />
        </div>
      ) : null}
      <IntegrationCardPresentationProvider value="setup-guide">
        <IntegrationCardGroup>
          <GiteaIntegrationCard {...reviewCardProps} />
        </IntegrationCardGroup>
      </IntegrationCardPresentationProvider>
    </div>
  )
}
