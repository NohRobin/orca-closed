import type { AutomaticSwitchProvider as Provider } from '../../../providers/accounts/automatic-switch-adapter'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { AccountSwitchSettings } from '../../../providers/accounts/automatic-account-switch'
import type { LimitUsage } from './terminal-limit-eligibility'

type Settings = Partial<AccountSwitchSettings>
type Refresh = (providers?: ReadonlySet<Provider>) => void
const claudeSelection = /^activeClaudeManagedAccountId(sByRuntime)?$/
const allScopes =
  /^(automaticAccountSwitching|accountCooldowns|accountFallbackCooldowns|pausedAccounts|automaticAccountSwitchFloors|providerAccountOrder)$/
const routes = new Map<Provider, RegExp>([
  ['claude', /^(activeClaudeManagedAccountId(sByRuntime)?|claudeManagedAccounts)$/]
])
export type TerminalLimitLifecycle = {
  notePtyExited: (ptyId: string) => void
  bindAvailability: (settings: () => Settings, dispose: () => void) => void
  refreshAvailability: Refresh
}

export function bindTerminalLimitAvailability(
  store: Pick<RuntimeStore, 'getSettings' | 'onSettingsChanged'>,
  limit: TerminalLimitLifecycle,
  mover: { clearHolderSnapshots: () => void },
  noteClaude: () => void
): void {
  const unsubSettings = store.onSettingsChanged?.((updates) => {
    const keys = Object.keys(updates)
    if (keys.some((key) => claudeSelection.test(key))) {
      noteClaude()
    }
    if ('automaticAccountSwitching' in updates && updates.automaticAccountSwitching !== true) {
      mover.clearHolderSnapshots()
    }
    if (keys.some((key) => allScopes.test(key))) {
      return limit.refreshAvailability()
    }
    const providers = new Set<Provider>()
    for (const [provider, route] of routes) {
      if (keys.some((key) => route.test(key))) {
        providers.add(provider)
      }
    }
    if (providers.size) {
      limit.refreshAvailability(providers)
    }
  })
  limit.bindAvailability(
    () => store.getSettings(),
    () => unsubSettings?.()
  )
}

export function watchLimitUsage(usage: LimitUsage | null | undefined, refresh: Refresh) {
  const state = usage?.onStateChange(() => refresh())
  const delta = usage?.onUsageChange((updates) =>
    refresh(new Set(updates.map(({ provider }) => provider)))
  )
  return () => {
    state?.()
    delta?.()
  }
}
