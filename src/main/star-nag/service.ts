import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../ipc/lazy-ipc-handle-group'
import type { Store } from '../persistence/loading-store/store'
import type { StatsCollector } from '../stats/collector'

export class StarNagService {
  constructor(_store: Store, _stats: StatsCollector) {}

  start(): void {}

  stop(): void {}

  registerIpcHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
    ipc.handle('star-nag:dismiss', () => {})
    ipc.handle('star-nag:later', () => {})
    ipc.handle('star-nag:complete', () => {})
    ipc.handle('star-nag:disable', () => {})
    ipc.handle('star-nag:openWeb', () => {})
    ipc.handle('star-nag:starOrca', () => ({ ok: false, reason: 'disabled' }))
    ipc.handle('star-nag:forceShow', () => false)
    ipc.handle('star-nag:watchRecorder', () => {})
    ipc.handle('star-nag:agentValueMoment', () => ({ ready: false }))
    ipc.handle('star-nag:showAgentValueMoment', () => {})
  }
}
