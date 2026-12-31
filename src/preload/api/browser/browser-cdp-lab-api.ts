import type {
  BrowserCdpLabBlockedEvent,
  BrowserCdpLabStatus
} from '../../../shared/browser/runtime/browser-cdp-lab'

/** window.api.browser members for the direct connection lab; absent in web and remote clients. */
export type BrowserCdpLabApi = {
  cdpLabStatus?: () => Promise<BrowserCdpLabStatus>
  setCdpLabEnabled?: (enabled: boolean) => Promise<BrowserCdpLabStatus>
  allowCdpLabAddress?: (address: string) => Promise<BrowserCdpLabStatus>
  withdrawCdpLabAddress?: (address: string) => Promise<BrowserCdpLabStatus>
  onCdpLabBlocked?: (callback: (event: BrowserCdpLabBlockedEvent) => void) => () => void
}
