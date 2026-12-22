import { ipcMain } from 'electron'
import type { BrowserExtensionsBannerAssignmentReply } from '../../shared/browser/extensions/browser-extensions-banner'
import type { ConsentState } from '../telemetry/consent'
import type { Store } from '../persistence/loading-store/store'

const DISABLED_CONSENT: ConsentState = { effective: 'disabled', reason: 'orca_disabled' }

export function registerTelemetryHandlers(_store: Store): void {
  ipcMain.handle(
    'telemetry:assignBrowserExtensionsBanner',
    (): BrowserExtensionsBannerAssignmentReply => ({ status: 'not_ready' })
  )
  ipcMain.handle('telemetry:track', (): boolean => false)
  ipcMain.handle('telemetry:setOptIn', (): void => {})
  ipcMain.handle('telemetry:getConsentState', (): ConsentState => DISABLED_CONSENT)
  ipcMain.handle('telemetry:acknowledgeBanner', (): void => {})
}
