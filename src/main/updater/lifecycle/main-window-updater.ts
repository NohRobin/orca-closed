import type { BrowserWindow } from 'electron'
import type { NativeSettingsProjection } from '../../core-desktop/native-settings-projection'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { markUpdaterSetupRegistered } from './updater-setup-registration'
import type { PreQuitCleanupFailureMode, UpdateInstallMode } from './updater-state'

type UpdaterSetupHooks = {
  onBeforeUpdateQuit?: () => void | Promise<void>
  onBeforeUpdateQuitFailure?: PreQuitCleanupFailureMode
  updateInstallMode?: UpdateInstallMode
  isServeMode?: boolean
  hasWorkingAgents?: () => boolean
}

export async function ensureAutoUpdaterConfigured(): Promise<void> {}

export function setupHeadlessServeAutoUpdater(
  _nativeSettings: NativeSettingsProjection,
  _runtime: Pick<OrcaRuntimeService, 'getAgentStatusSnapshotFn'>,
  _options: UpdaterSetupHooks
): void {
  markUpdaterSetupRegistered()
}

export function scheduleMainWindowAutoUpdaterSetup(
  _mainWindow: BrowserWindow,
  _nativeSettings: NativeSettingsProjection,
  _options?: UpdaterSetupHooks
): void {
  markUpdaterSetupRegistered()
}
