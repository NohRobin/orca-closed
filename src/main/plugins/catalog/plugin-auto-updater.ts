import type {
  PluginAutoUpdateState,
  PluginUpdateHold
} from '../../../shared/plugins/catalog/plugin-update-policy'
import type {
  DiscoveredPlugin,
  ValidDiscoveredPlugin
} from '../discovery/plugin-discovery'
import type { PluginPolicySource } from '../activation/plugin-activation-policy'
import type { PluginMarketplaceInstaller } from './plugin-marketplace-installer'
import type { PluginReleaseFirstSeenStore } from './plugin-release-first-seen-store'
import type { PluginServiceOptions } from '../plugin-service-options'

export const PLUGIN_AUTO_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000
export const PLUGIN_AUTO_UPDATE_HOLD_BACK_MS = 12 * 60 * 60 * 1000

type AutoUpdatePluginService = {
  readonly options: PluginPolicySource & Pick<PluginServiceOptions, 'userDataPath'>
  getDiscovered: () => readonly DiscoveredPlugin[]
  findValidPlugin: (pluginKey: string) => ValidDiscoveredPlugin | null
  refresh: () => Promise<void>
}

type AutoUpdateInstaller = Pick<
  PluginMarketplaceInstaller,
  'readInstallLockfile' | 'findInstalledUpdateListing' | 'previewInstalledUpdate' | 'install'
>

export class PluginAutoUpdater {
  private readonly state: PluginAutoUpdateState = { updated: {}, needsReview: {} }
  private readonly held: Record<string, PluginUpdateHold> = {}

  constructor(_options: {
    pluginService: AutoUpdatePluginService
    installer: AutoUpdateInstaller
    firstSeen: Pick<PluginReleaseFirstSeenStore, 'firstSeen'>
    isEnabled: () => boolean
    refreshCatalogs: () => Promise<unknown>
    refreshKillList: () => Promise<unknown>
    approve: (pluginKey: string, reviewedFingerprint: string) => Promise<void>
    onChanged: (state: PluginAutoUpdateState, updatedNow: PluginAutoUpdateState['updated']) => void
    now?: () => number
  }) {}

  getState(): PluginAutoUpdateState {
    return this.state
  }

  getHeldForReview(): Readonly<Record<string, PluginUpdateHold>> {
    return this.held
  }

  run(): Promise<void> {
    return Promise.resolve()
  }

  syncPeriodicRun(_enabled: boolean, _intervalMs = PLUGIN_AUTO_UPDATE_INTERVAL_MS): void {}

  dispose(): void {}
}
