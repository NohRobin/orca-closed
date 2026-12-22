import type { ResetConfirmation } from '../../status-bar/accounts/ResetCredits'
import { type ComponentProps, useState } from 'react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { ProviderAccountsSnapshot } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { getManagedAccountPrimaryLabel } from '../../../../../shared/agent-accounts/managed-account-display-names'
import { useAppStore } from '../../../store/index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getProviderAccountActiveIdForView } from '../../provider-accounts/provider-account-visibility'
import { buildClaudeResetDialogProps } from '../../status-bar/accounts/claude-reset-slots'
import { formatClaudeResetTooltip } from '../../status-bar/accounts/claude-reset-copy'
import { useClaudeResetAction } from '../../status-bar/accounts/use-claude-reset-action'
import type { AccountsPaneResetAction, AccountsPaneSectionModel } from './accounts-pane-types'
import type { useAccountsPaneRoster } from './use-accounts-pane-roster'

function matchesLiveLocalSelection(accountId: string): boolean {
  const store = useAppStore.getState()
  const settings = store.settings
  const activeId =
    settings?.activeClaudeManagedAccountIdsByRuntime?.host ??
    settings?.activeClaudeManagedAccountId ??
    null
  const reading = store.rateLimits.claude
  return activeId === accountId && reading?.usageMetadata?.readingAccount?.accountId === accountId
}

export function useAccountsPaneResetActions(
  model: AccountsPaneSectionModel,
  context: {
    scopeEnvironmentId: string | null
    refreshScopeKey: string
    wslHostDistro: string | null
    claudeSectionShown: boolean
    roster: ReturnType<typeof useAccountsPaneRoster>
  }
): {
  claudeReset: AccountsPaneResetAction
  resetDialogProps: ComponentProps<typeof ResetConfirmation> | null
} {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const { scopeEnvironmentId, refreshScopeKey, wslHostDistro, claudeSectionShown, roster } = context
  const {
    isRemoteAccountScope,
    accountRuntime,
    accountRuntimeSentenceLabel,
    accountRuntimeUnavailable,
    claudeAccounts
  } = model
  const claudeRateLimits = useAppStoreKey('rateLimits', (rateLimits) => rateLimits.claude)
  const claudeRateLimitTarget = useAppStoreKey(
    'rateLimits',
    (rateLimits) => rateLimits.claudeTarget
  )
  const liveLocalActiveClaudeAccountId = useAppStoreKey(
    'settings',
    (settings) =>
      settings?.activeClaudeManagedAccountIdsByRuntime?.host ??
      settings?.activeClaudeManagedAccountId ??
      null
  )
  const [activeClaudeResetTarget, setActiveClaudeResetTarget] = useState<{
    scopeKey: string
    accountId: string
  } | null>(null)
  const activeClaudeAccountId = getProviderAccountActiveIdForView(claudeAccounts, accountRuntime)
  const remoteRateLimits =
    scopeEnvironmentId && roster.ownerUsage?.environmentId === scopeEnvironmentId
      ? roster.ownerUsage.rateLimits
      : null
  const liveClaudeLimits = isRemoteAccountScope
    ? (remoteRateLimits?.claude ?? null)
    : claudeRateLimits
  const remoteHostSnapshot: ProviderAccountsSnapshot | null =
    isRemoteAccountScope && remoteRateLimits
      ? {
          claude: roster.ownerClaudeAccounts,
          rateLimits: remoteRateLimits
        }
      : null
  const localClaudeSelectionMatchesLive =
    isRemoteAccountScope ||
    (claudeRateLimitTarget.runtime === 'host' &&
      activeClaudeAccountId !== null &&
      liveLocalActiveClaudeAccountId === activeClaudeAccountId &&
      liveClaudeLimits?.usageMetadata?.readingAccount?.accountId === activeClaudeAccountId)
  const hostResetAllowed =
    !accountRuntimeUnavailable && accountRuntime.runtime === 'host' && !wslHostDistro
  const claudeReset = useClaudeResetAction(
    liveClaudeLimits,
    scopeEnvironmentId,
    remoteHostSnapshot,
    claudeSectionShown,
    claudeSectionShown &&
      hostResetAllowed &&
      localClaudeSelectionMatchesLive &&
      liveClaudeLimits !== null
  )

  const activeClaudeResetAccountId =
    (claudeReset.isRedeemingReset || claudeReset.resetConfirmOpen || claudeReset.resetFailed) &&
    activeClaudeResetTarget?.scopeKey === refreshScopeKey
      ? activeClaudeResetTarget.accountId
      : null

  const claudeResetAccountId = isRemoteAccountScope
    ? claudeReset.confirmedAccountId
    : (activeClaudeResetAccountId ?? activeClaudeAccountId)
  const claudeResetAccount = claudeResetAccountId
    ? claudeAccounts.accounts.find((entry) => entry.id === claudeResetAccountId)
    : undefined
  const claudeResetTooltip =
    claudeReset.resetCreditCount !== null
      ? formatClaudeResetTooltip(
          claudeReset.offers,
          claudeReset.resetCreditCount,
          claudeReset.resetFailed,
          t
        )
      : undefined
  const claudeResetDialogProps = buildClaudeResetDialogProps(claudeReset, {
    t,
    intlLocale,
    accountLabel: claudeResetAccount
      ? getManagedAccountPrimaryLabel(claudeResetAccount)
      : undefined,
    hostLabel: isRemoteAccountScope ? accountRuntimeSentenceLabel : undefined,
    onConfirm: () => {
      if (
        !isRemoteAccountScope &&
        activeClaudeResetAccountId &&
        !matchesLiveLocalSelection(activeClaudeResetAccountId)
      ) {
        claudeReset.setResetConfirmOpen(false)
        return
      }
      return claudeReset.handleConfirmReset()
    }
  })

  return {
    claudeReset: {
      canRedeem: claudeReset.canRedeemReset,
      creditCount: claudeReset.resetCreditCount ?? 0,
      isRedeeming: claudeReset.isRedeemingReset,
      redeemingAccountId: activeClaudeResetAccountId,
      failed: claudeReset.resetFailed,
      tooltip: claudeResetTooltip,
      onReset: (accountId: string) => {
        if (!isRemoteAccountScope && !matchesLiveLocalSelection(accountId)) {
          return
        }
        setActiveClaudeResetTarget({ scopeKey: refreshScopeKey, accountId })
        claudeReset.handleResetMenuSelect()
      }
    },
    resetDialogProps: claudeResetDialogProps
  }
}
