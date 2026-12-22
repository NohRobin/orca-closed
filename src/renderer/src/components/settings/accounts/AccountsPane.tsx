import { ResetConfirmation } from '../../status-bar/accounts/ResetCredits'
import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { withManagedAccountDisplayNames } from '../../../../../shared/agent-accounts/managed-account-display-names'
import { useObservedAccountUsage } from './use-observed-account-usage'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { getProviderAccountsOwnerKey } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { getAccountsClaudeSearchEntries } from './accounts-claude-search'
import {
  getAccountsLocationSearchEntries,
  getAccountsOpencodeSearchEntries
} from './accounts-search'
import { AccountDirectory } from './account-directory'
import { matchesSettingsSearch } from '../search/settings-search'
import { providerAccountMatchesView } from '../../provider-accounts/provider-account-visibility'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type {
  AccountsPaneProps,
  AccountsPaneSectionModel,
  ProviderAccountAction,
  RemoveAccountTarget,
  RenameAccountTarget
} from './accounts-pane-types'
import { EMPTY_WSL_DISTROS, getSelectedAccountRuntime } from './scope/accounts-pane-runtime'
import { getRuntimeSentenceLabel } from '../../../lib/provider-accounts/account-runtime-label'
import { createAccountsPaneRunners } from './accounts-pane-account-actions'
import { renderAccountsLocationSection } from './scope/accounts-pane-location-section'
import { isSystemDefaultActive } from './scope/system-default-lanes'
import { renderClaudeAccountsSection } from './claude/accounts-pane-claude-section'
import { renderOpenCodeAccountsSection } from './providers/accounts-pane-opencode-section'
import { ManagedDataAccountsSection } from './providers/ManagedDataAccountsSection'
import { renderAccountsRemovalDialogs } from './accounts-pane-removal-dialogs'
import { useAccountsPaneOrder } from './accounts-pane-order'
import { useProviderSummaryUsage } from './use-provider-summary-usage'
import { useAccountsPaneRoster } from './use-accounts-pane-roster'
import { useAccountsPaneUsageActions } from './use-accounts-pane-usage-actions'
import { useAutomaticAccountSwitching } from './providers/AutomaticAccountSwitchingSetting'
import { appStoreActions } from '@/store/actions'

export function AccountsPane({
  settings,
  updateSettings,
  updateSettingsOrThrow,
  hostScope,
  nativeAccounts = false,
  onAccountLocationChange,
  wslSupportedPlatform = false,
  wslAvailable = false,
  wslDistros = EMPTY_WSL_DISTROS,
  wslCapabilitiesLoading = false,
  accountOwnerPlatform = null,
  wslHostDistro = null
}: AccountsPaneProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const searchQuery = useAppStoreKey('settingsSearchQuery')
  const recordFeatureInteraction = appStoreActions.recordFeatureInteraction
  const runtimeEnvironments = useAppStoreKey('runtimeEnvironments')
  const recordedOpenCodeSettingEditsRef = useRef<Set<'cookie' | 'workspaceId' | 'apiKey'>>(
    new Set()
  )
  const localAccountRuntime = getSelectedAccountRuntime(
    nativeAccounts ? { ...settings, localAccountRuntime: 'host' } : settings,
    wslSupportedPlatform,
    wslAvailable,
    wslDistros,
    wslCapabilitiesLoading,
    wslHostDistro,
    t
  )
  // Route all account actions to the Settings-selected owner, independent of focused host (#7973).
  const accountOwner = hostScope.target
  const isRemoteAccountScope = accountOwner.kind === 'environment'
  const scopeEnvironmentId = runtimeTargetEnvironmentId(hostScope.target)
  // Late select/remove results belong to their original owner, not the newly shown host.
  const accountOwnerKey = getProviderAccountsOwnerKey(accountOwner)
  const currentAccountOwnerKeyRef = useRef(accountOwnerKey)
  useEffect(() => {
    currentAccountOwnerKeyRef.current = accountOwnerKey
  }, [accountOwnerKey])
  const isCurrentAccountOwner = (): boolean => currentAccountOwnerKeyRef.current === accountOwnerKey
  // Keep real names separate so scope labels cannot interpolate prose fallbacks.
  const remoteServerName = isRemoteAccountScope
    ? (runtimeEnvironments.find((entry) => entry.id === scopeEnvironmentId)?.name ?? null)
    : null
  const remoteServerLabel = isRemoteAccountScope
    ? (remoteServerName ??
      t('auto.components.settings.AccountsPane.remoteServerFallback', 'the remote server'))
    : null
  const accountRuntime = isRemoteAccountScope
    ? { runtime: 'host' as const, label: remoteServerLabel ?? '' }
    : localAccountRuntime
  const accountRuntimeSentenceLabel = isRemoteAccountScope
    ? accountRuntime.label
    : getRuntimeSentenceLabel(accountRuntime)
  const localAccountRuntimeSentenceLabel = getRuntimeSentenceLabel(localAccountRuntime)
  const roster = useAccountsPaneRoster(scopeEnvironmentId)
  const remoteRateLimits =
    scopeEnvironmentId && roster.ownerUsage?.environmentId === scopeEnvironmentId
      ? roster.ownerUsage.rateLimits
      : null
  const usage = useProviderSummaryUsage(isRemoteAccountScope, remoteRateLimits)
  const [claudeAction, setClaudeAction] = useState<ProviderAccountAction>('idle')
  const accountOrder = useAccountsPaneOrder(
    scopeEnvironmentId,
    settings,
    updateSettingsOrThrow,
    roster.reloadRoster,
    t
  )
  const automaticSwitching = useAutomaticAccountSwitching({
    available: accountOrder !== undefined && !wslHostDistro,
    environmentId: scopeEnvironmentId,
    settings,
    updateSettingsOrThrow
  })
  const claudeSectionShown = matchesSettingsSearch(searchQuery, getAccountsClaudeSearchEntries())
  const { claudeAccountUsage } = useObservedAccountUsage({
    isRemoteAccountScope,
    ownerUsage: remoteRateLimits,
    localTargetUsage: roster.localTargetUsage,
    claudeShown: claudeSectionShown
  })
  // This desktop's names change with its settings, e.g. a rename in another window.
  const localNames = isRemoteAccountScope ? undefined : settings.managedAccountDisplayNames
  const claudeAccounts = useMemo(
    () => withManagedAccountDisplayNames(roster.ownerClaudeAccounts, localNames, 'claude'),
    [roster.ownerClaudeAccounts, localNames]
  )
  const [removeClaudeTarget, setRemoveClaudeTarget] = useState<RemoveAccountTarget | null>(null)
  const [renameSession, setRenameSession] = useState<{
    ownerKey: string
    target: RenameAccountTarget
  } | null>(null)
  const [renamingAccountKeys, setRenamingAccountKeys] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const renameTarget = renameSession?.ownerKey === accountOwnerKey ? renameSession.target : null
  const setRenameTarget = (next: SetStateAction<RenameAccountTarget | null>): void =>
    setRenameSession((current) => {
      const active = current?.ownerKey === accountOwnerKey ? current.target : null
      const resolved = typeof next === 'function' ? next(active) : next
      return resolved ? { ownerKey: accountOwnerKey, target: resolved } : null
    })
  const accountVisibilityOptions = {
    remoteOwner: isRemoteAccountScope,
    ownerPlatform: accountOwnerPlatform
  }
  const matchesView = (account: Parameters<typeof providerAccountMatchesView>[0]) =>
    providerAccountMatchesView(account, accountRuntime, accountVisibilityOptions)
  const visibleClaudeAccounts = claudeAccounts.accounts.filter(matchesView)
  const accountRuntimeUnavailable =
    accountRuntime.runtime === 'wsl' && !wslAvailable && !wslCapabilitiesLoading

  const recordOpenCodeSettingEdit = (field: 'cookie' | 'workspaceId' | 'apiKey'): void => {
    if (!recordedOpenCodeSettingEditsRef.current.has(field)) {
      recordedOpenCodeSettingEditsRef.current.add(field)
      recordFeatureInteraction('usage-tracking')
    }
  }
  const usageCredentialHostNamed = Boolean(remoteServerName?.trim())
  // One construction site: each runner reads the owner ref only when its action settles.
  const { runClaudeAccountAction, renameAccount } = createAccountsPaneRunners({
    accountOwner,
    hostLabel: usageCredentialHostNamed ? remoteServerLabel : null,
    isCurrentAccountOwner,
    accountRuntime,
    isRemoteAccountScope,
    claudeAccounts,
    setClaudeAccounts: (next) => {
      roster.setClaudeAccounts(next)
      roster.setClaudeAccountsLoaded(true)
    },
    setClaudeAction,
    setRenamingAccountKeys,
    fetchSettings: appStoreActions.fetchSettings,
    recordFeatureInteraction
  })
  const baseModel: AccountsPaneSectionModel = {
    settings,
    accountOrder: accountOrder && {
      ...accountOrder,
      save: automaticSwitching?.enabled ? accountOrder.save : undefined
    },
    pausedAccounts: automaticSwitching?.pausedAccounts,
    accountOwner,
    updateSettings,
    updateSettingsOrThrow,
    onAccountLocationChange,
    searchQuery,
    recordFeatureInteraction,
    wslSupportedPlatform,
    wslAvailable,
    wslDistros,
    wslCapabilitiesLoading,
    localAccountRuntime,
    localAccountRuntimeSentenceLabel,
    isRemoteAccountScope,
    remoteServerName,
    accountRuntime,
    accountRuntimeSentenceLabel,
    accountRuntimeUnavailable,
    accountVisibilityOptions,
    claudeAccounts,
    claudeAction,
    visibleClaudeAccounts,
    systemClaudeActive:
      roster.claudeAccountsLoaded &&
      isSystemDefaultActive(
        claudeAccounts,
        visibleClaudeAccounts,
        accountRuntime,
        accountVisibilityOptions
      ),
    setRemoveClaudeTarget,
    renameTarget,
    setRenameTarget,
    renameAccount,
    renamingAccountKeys,
    runClaudeAccountAction,
    claudeAccountsLoaded: roster.claudeAccountsLoaded,
    rosterFailed: roster.rosterFailed,
    reloadRoster: roster.reloadRoster,
    ...usage.credentials,
    claudeAccountUsage,
    recordOpenCodeSettingEdit
  }
  const { usageActions, resetDialogProps } = useAccountsPaneUsageActions(baseModel, {
    wslHostDistro,
    roster
  })
  const model: AccountsPaneSectionModel = { ...baseModel, usageActions }
  const managedData = { target: accountOwner, pausedAccounts: model.pausedAccounts }
  const managedDataShown = !searchQuery || /opencode|account/i.test(searchQuery)
  const matches = (entries: ReturnType<typeof getAccountsLocationSearchEntries>): boolean =>
    matchesSettingsSearch(searchQuery, entries)
  const location =
    wslSupportedPlatform &&
    !isRemoteAccountScope &&
    !wslHostDistro &&
    matches(getAccountsLocationSearchEntries())
      ? renderAccountsLocationSection(model, t)
      : null
  const providerSections = [
    null,
    claudeSectionShown ? renderClaudeAccountsSection(model, t, intlLocale) : null,
    managedDataShown ? (
      <ManagedDataAccountsSection key="opencode" provider="opencode" {...managedData} />
    ) : null,
    matches(getAccountsOpencodeSearchEntries()) ? renderOpenCodeAccountsSection(model, t) : null
  ]

  return (
    <div className="space-y-6">
      {renderAccountsRemovalDialogs(model, removeClaudeTarget, t)}
      {resetDialogProps && <ResetConfirmation {...resetDialogProps} />}
      <AccountDirectory
        key={`${accountOwnerKey}:${accountRuntime.runtime}:${accountRuntime.wslDistro ?? ''}`}
        model={model}
        location={location}
        automaticSwitching={automaticSwitching}
      >
        {providerSections}
      </AccountDirectory>
    </div>
  )
}
