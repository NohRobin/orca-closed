import { ipcRenderer } from 'electron'
import { browserGuestRegistrationAndDownloadsApi } from './browser-bridge-guest-registration-and-downloads'
import { browserSiteDisplayApi } from './browser-bridge-site-display'
import { browserCookieImportApi } from './browser-bridge-cookie-import'
import { browserPageInteractionAndSessionsApi } from './browser-bridge-page-interaction-and-sessions'
import { browserExtensionsApi } from './browser-bridge-extensions'
import { browserExtensionToolbarApi } from './browser-bridge-extension-toolbar'
import { browserExtensionSidePanelApi } from './browser-bridge-extension-side-panels'
import { browserExtensionWebStoreApi } from './browser-bridge-extension-webstore'
import { browserExtensionContextMenuApi } from './browser-bridge-extension-context-menu'
import { browserPasskeyRequestsApi } from './browser-bridge-passkey-requests'
import { browserSignInImportApi } from './browser-bridge-sign-in-import'
import { browserRemoteHostControlApi } from './browser-bridge-remote-host-control'
import type { BrowserCdpLabBlockedEvent } from '../../../shared/browser/runtime/browser-cdp-lab'
import { subscribeToIpc } from '../subscribe-to-ipc'
import type { PreloadApi } from '../../api-types'

export const browserApi = {
  cdpLabStatus: () => ipcRenderer.invoke('browser:cdpLabStatus'),
  setCdpLabEnabled: (enabled: boolean) => ipcRenderer.invoke('browser:cdpLabSetEnabled', enabled),
  allowCdpLabAddress: (address: string) =>
    ipcRenderer.invoke('browser:cdpLabAllowAddress', address),
  withdrawCdpLabAddress: (address: string) =>
    ipcRenderer.invoke('browser:cdpLabWithdrawAddress', address),
  onCdpLabBlocked: (callback: (event: BrowserCdpLabBlockedEvent) => void) =>
    subscribeToIpc(
      'browser:cdpLabBlocked',
      (_event: Electron.IpcRendererEvent, blocked: BrowserCdpLabBlockedEvent) => callback(blocked)
    ),
  ...browserGuestRegistrationAndDownloadsApi,
  ...browserSiteDisplayApi,
  ...browserPageInteractionAndSessionsApi,
  ...browserCookieImportApi,
  ...browserExtensionsApi,
  ...browserExtensionToolbarApi,
  ...browserExtensionSidePanelApi,
  ...browserExtensionWebStoreApi,
  ...browserExtensionContextMenuApi,
  ...browserPasskeyRequestsApi,
  ...browserSignInImportApi,
  ...browserRemoteHostControlApi
} satisfies PreloadApi['browser']
