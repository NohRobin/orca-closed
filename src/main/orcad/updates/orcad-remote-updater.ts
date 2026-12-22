import type {
  RemoteServerUpdaterSnapshot,
  RemoteServerUpdateSupport
} from '../../../shared/remote-runtime/host-catalog/remote-server-update'
import type { UpdateStatus } from '../../../shared/updater/update-status-types'
import { configureRemoteServerUpdater } from '../../runtime/hosts/management/remote-server-updater'
import {
  defaultOrcadAppVersion,
  readInitialOrcadUpdateStatus,
  type OrcadRemoteUpdaterController,
  type OrcadRemoteUpdaterSetupOptions
} from './orcad-remote-updater-eligibility'
import { orcadRemoteUpdateSupport } from './orcad-update-team-policy'

export type { OrcadRemoteUpdaterController } from './orcad-remote-updater-eligibility'

const ADVERTISES_CAPABILITY = false
const SUPPORT: RemoteServerUpdateSupport = {
  installMode: 'unsupported-headless-serve',
  automatic: false,
  reason: 'updater-unavailable'
}

export async function createOrcadRemoteUpdaterController(
  options: OrcadRemoteUpdaterSetupOptions
): Promise<OrcadRemoteUpdaterController> {
  const { userDataPath } = options
  const getAppVersion = options.getAppVersion ?? defaultOrcadAppVersion
  const status: UpdateStatus = await readInitialOrcadUpdateStatus(userDataPath)

  const getSnapshot = (runtimeId: string): RemoteServerUpdaterSnapshot => {
    const appVersion = getAppVersion()
    return {
      appVersion,
      runtimeId,
      support: orcadRemoteUpdateSupport(appVersion, SUPPORT),
      status
    }
  }

  return {
    getSnapshot,
    check: (runtimeId) => getSnapshot(runtimeId),
    download: (runtimeId) => getSnapshot(runtimeId),
    install: async () => {
      throw new Error('Remote server updates are disabled in this build.')
    },
    close: async () => {}
  }
}

export async function configureOrcadRemoteUpdater(
  options: OrcadRemoteUpdaterSetupOptions
): Promise<void> {
  configureRemoteServerUpdater(
    await createOrcadRemoteUpdaterController(options),
    SUPPORT.installMode,
    ADVERTISES_CAPABILITY
  )
}
