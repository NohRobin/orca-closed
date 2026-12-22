import type { autoUpdater as electronUpdaterAutoUpdater } from 'electron-updater'

export type ElectronAutoUpdater = typeof electronUpdaterAutoUpdater

export function loadElectronAutoUpdater(): ElectronAutoUpdater {
  throw new Error('Auto-updater is disabled in air-gapped builds.')
}
