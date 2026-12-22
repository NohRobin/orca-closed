import type { BrowserWindow } from 'electron'
import type {
  InstallReadiness,
  LinuxPackageInstallInstructions,
  QuitAndInstallAdmission,
  UpdateCheckOptions,
  UpdateStatus
} from '../../shared/updater/update-status-types'
import type {
  RemoteServerUpdateInstallOptions,
  RemoteServerUpdateInstallResult,
  RemoteServerUpdaterSnapshot,
  RemoteServerUpdateSupport
} from '../../shared/remote-runtime/host-catalog/remote-server-update'
import type { ReleaseBuild, ReleaseChannel } from '../../shared/updater/release-channel'
import type { ReleaseBuildListOptions } from './releases/updater-release-build-cache'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'
import type { UpdateInstallMode } from './lifecycle/updater-state'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { registerUpdaterService } from './updater-service-slot'

const IDLE_STATUS: UpdateStatus = { state: 'idle' }
const DISABLED_REMOTE_SUPPORT: RemoteServerUpdateSupport = {
  installMode: 'unsupported-headless-serve',
  automatic: false,
  reason: 'updater-unavailable'
}

function currentVersion(): string {
  return hasAppEnvironment() ? getAppEnvironment().getVersion() : '0.0.0'
}

registerUpdaterService({
  getUpdateStatus: () => IDLE_STATUS,
  isQuittingForUpdate: () => false,
  isNativeUpdateInstallUnderWay: () => false,
  applyTeamPolicyBeforeQuit: () => {},
  applyAutomaticUpdatesSetting: () => {}
})

export function resolveUpdateInstallMode(isServeMode: boolean): UpdateInstallMode {
  return isServeMode ? 'unsupported-headless-serve' : 'interactive'
}

export function getUpdateStatus(): UpdateStatus {
  return IDLE_STATUS
}

export function getRemoteServerUpdateSupport(): RemoteServerUpdateSupport {
  return DISABLED_REMOTE_SUPPORT
}

export function getRemoteServerUpdaterSnapshot(runtimeId: string): RemoteServerUpdaterSnapshot {
  return {
    appVersion: currentVersion(),
    runtimeId,
    support: DISABLED_REMOTE_SUPPORT,
    status: IDLE_STATUS
  }
}

export function checkForRemoteServerUpdate(
  runtimeId: string,
  _options?: UpdateCheckOptions
): RemoteServerUpdaterSnapshot {
  return getRemoteServerUpdaterSnapshot(runtimeId)
}

export function downloadRemoteServerUpdate(runtimeId: string): RemoteServerUpdaterSnapshot {
  return getRemoteServerUpdaterSnapshot(runtimeId)
}

export function installRemoteServerUpdate(
  _runtimeId: string,
  _options?: RemoteServerUpdateInstallOptions
): RemoteServerUpdateInstallResult {
  throw new Error('Automatic updates are disabled in this build.')
}

export function checkForUpdates(): void {}

export function checkForUpdatesFromMenu(_options?: UpdateCheckOptions): void {}

export function applyAutomaticUpdatesSetting(): void {}

export function downloadUpdate(): void {}

export function quitAndInstall(): QuitAndInstallAdmission {
  return { accepted: false, reason: 'unsupported-install' }
}

export function getInstallReadiness(_expectedVersion?: string): InstallReadiness {
  return { ok: false, reason: 'unsupported-install' }
}

export async function snoozeRequiredUpdate(): Promise<void> {}

export function isQuittingForUpdate(): boolean {
  return false
}

export function isNativeUpdateInstallUnderWay(): boolean {
  return false
}

export function applyTeamPolicyBeforeQuit(): void {}

export async function getLinuxPackageInstallInstructions(): Promise<LinuxPackageInstallInstructions> {
  return {
    ok: false,
    reason: 'no-package-manager',
    message: 'Automatic updates are disabled in this build.'
  }
}

export async function showLinuxPackage(): Promise<void> {}

export async function listAvailableReleaseBuilds(
  _channel: ReleaseChannel,
  _options?: ReleaseBuildListOptions
): Promise<ReleaseBuild[]> {
  return []
}

export function dismissNudge(): void {}

export function dismissAvailableUpdate(): void {}

export function setupAutoUpdater(
  _mainWindow: BrowserWindow | null,
  _opts?: UpdaterSetupOptions
): void {}
