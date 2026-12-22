import type { Translate } from '@/i18n/use-translate'
import { getManagedAccountPrimaryLabel } from '../../../../../shared/agent-accounts/managed-account-display-names'
import { getObservedAccountUsage } from '../../../../../shared/agent-usage/rate-limits/account-usage-observations'
import {
  getProviderAccountRuntime,
  providerAccountIsActiveInView
} from '../../provider-accounts/provider-account-visibility'
import type { AccountsPaneSectionModel } from './accounts-pane-types'

export function managedProviderSummary(
  model: AccountsPaneSectionModel,
  _provider: 'claude',
  t: Translate
) {
  const rows = model.visibleClaudeAccounts
  const selected = rows.filter((account) =>
    providerAccountIsActiveInView(
      account,
      model.claudeAccounts,
      model.accountRuntime,
      model.accountVisibilityOptions
    )
  )
  const current = selected[0]
  const loaded = model.claudeAccountsLoaded !== false
  const systemActive = loaded && model.systemClaudeActive
  const usage = model.claudeAccountUsage
  const runtime = model.accountRuntime
  const systemUsage = getObservedAccountUsage(usage, {
    accountId: null,
    runtime: runtime.runtime,
    wslDistro: runtime.wslDistro ?? null
  })
  const warning = current && 'needsSignIn' in current && current.needsSignIn
  return {
    loaded,
    count: loaded ? rows.length : undefined,
    current:
      selected.length > 1
        ? t('accounts.directory.multiple', '{{value0}} active', { value0: selected.length })
        : current
          ? getManagedAccountPrimaryLabel(current)
          : systemActive
            ? t('auto.components.settings.AccountsPane.f2a265f8c7', 'System default')
            : undefined,
    limits:
      selected.length > 1 || warning
        ? null
        : current
          ? getObservedAccountUsage(usage, {
              accountId: current.id,
              ...getProviderAccountRuntime(current)
            })
          : systemActive
            ? systemUsage
            : null,
    systemUsage,
    systemActive
  }
}
