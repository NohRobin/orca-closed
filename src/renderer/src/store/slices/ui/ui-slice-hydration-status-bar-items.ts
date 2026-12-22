import type { PersistedUIState } from '../../../../../shared/orca-profiles/persisted-ui-state-types'
import type { StatusBarItem } from '../../../../../shared/ui-chrome/ui-chrome-types'
import {
  applyDefaultOnStatusBarItems,
  DEFAULT_STATUS_BAR_ITEMS
} from '../../../../../shared/status-bar/status-bar-defaults'

export function hydrateStatusBarItems(ui: PersistedUIState): StatusBarItem[] {
  const applied = applyDefaultOnStatusBarItems(ui)
  const items = applied.items.filter((item) => DEFAULT_STATUS_BAR_ITEMS.includes(item))
  // Main applies this on profile load too, since a headless serve never runs a renderer.
  if (
    typeof window !== 'undefined' &&
    (applied.needsSave || items.length !== applied.items.length)
  ) {
    window.api.ui.set({ statusBarItems: items, ...applied.flags }).catch(console.error)
  }
  return items
}
