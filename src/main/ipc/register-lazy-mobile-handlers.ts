import { ipcMain } from 'electron'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import type { DesktopPairingNotification } from '../../shared/remote-runtime/pairing/desktop-pairing-notification'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'

const LAZY_MOBILE_CHANNELS = [
  'mobile:listNetworkInterfaces',
  'mobile:getRuntimePairingUrl',
  'mobile:listRuntimeAccessGrants',
  'mobile:revokeRuntimeAccess'
] as const

export function registerLazyMobileHandlers(
  rpcServer: OrcaRuntimeRpcServer,
  dependencies: {
    consumePendingUnpairedDeviceAuthFailure: (webContentsId: number) => boolean
    consumePendingPairingNotifications: (webContentsId: number) => DesktopPairingNotification[]
  }
): void {
  ipcMain.handle('mobile:consumePendingUnpairedDeviceAuthFailure', (event) => {
    if (event.sender.isDestroyed() || event.sender.getType() !== 'window') {
      return false
    }
    return dependencies.consumePendingUnpairedDeviceAuthFailure(event.sender.id)
  })
  ipcMain.handle('mobile:consumePendingPairingNotifications', (event) => {
    if (event.sender.isDestroyed() || event.sender.getType() !== 'window') {
      return []
    }
    return dependencies.consumePendingPairingNotifications(event.sender.id)
  })
  registerLazyIpcHandleGroup(LAZY_MOBILE_CHANNELS, async (ipc) => {
    const { registerMobileHandlers } = await import('./mobile')
    registerMobileHandlers(rpcServer, {}, ipc)
  })
}
