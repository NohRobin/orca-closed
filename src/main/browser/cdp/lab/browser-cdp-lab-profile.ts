import type { BrowserSessionProfile } from '../../../../shared/browser/workspaces/browser-workspace-types'
import { session, webContents, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  BROWSER_CDP_LAB_PROFILE_PREFIX,
  browserCdpLabAddress,
  parseBrowserCdpLabAddress,
  type BrowserCdpLabStatus
} from '../../../../shared/browser/runtime/browser-cdp-lab'
import { browserSessionRegistry } from '../../sessions/profiles/browser-session-registry'
import { installBrowserSessionPartitionPoliciesSync } from '../../sessions/partition-policies/browser-session-partition-policies'
import { holdBrowserSessionWebRequest } from '../../sessions/requests/browser-session-web-request-owner'
import { browserManager } from '../../guest-lifecycle/manager/browser-manager'
import {
  allowsBrowserCdpLabRequest,
  blockedBrowserCdpLabAddresses,
  browserCdpLabAddresses,
  forgetBlockedBrowserCdpLabAddresses,
  markBrowserCdpLabSession,
  onBrowserCdpLabBlocked,
  replaceBrowserCdpLabAddresses
} from './browser-cdp-lab-session-policy'
import {
  browserCdpLabPageBlockedText,
  sendBrowserCdpLabBlocked
} from './browser-cdp-lab-blocked-notice'

type LabProfile = { profile: BrowserSessionProfile; session: Session; disable: () => void }
let active: LabProfile | null = null
let starting: Promise<LabProfile> | null = null
const revoked = new Set<() => void>()

export function getBrowserCdpLabStatus(): BrowserCdpLabStatus {
  return {
    profileId: active?.profile.id ?? null,
    addresses: browserCdpLabAddresses(),
    blocked: active ? blockedBrowserCdpLabAddresses(active.session) : []
  }
}

export function activeBrowserCdpLabSession(): Session | null {
  return active?.session ?? null
}

export function onBrowserCdpLabRevoked(revoke: () => void): () => void {
  revoked.add(revoke)
  return () => revoked.delete(revoke)
}

export async function setBrowserCdpLabEnabled(enabled: boolean): Promise<BrowserCdpLabStatus> {
  if (!enabled) {
    starting = null
    const current = active
    active = null
    if (current) {
      current.disable()
      for (const revoke of revoked) {
        revoke()
      }
      browserSessionRegistry.setTransientProfile(current.profile.id, null)
      void current.session.clearStorageData().catch(() => {})
      // Only unused ones: a stream still open in a tab lasts until that tab closes.
      await current.session.closeAllConnections().catch(() => {})
    }
  } else if (!active) {
    const pending = (starting ??= createLabProfile())
    try {
      const created = await pending
      if (pending === starting) {
        starting = null
        active = created
        browserSessionRegistry.setTransientProfile(created.profile.id, created.profile)
      } else if (active !== created) {
        created.disable()
      }
    } finally {
      if (pending === starting) {
        starting = null
      }
    }
  }
  return getBrowserCdpLabStatus()
}

/** Only a person may call this, through the settings: see the IPC handler. */
export async function allowBrowserCdpLabAddress(text: string): Promise<BrowserCdpLabStatus> {
  const input = parseBrowserCdpLabAddress(text)
  if ('problem' in input) {
    throw new Error('실험실에 추가할 수 없는 주소입니다.')
  }
  if (!browserCdpLabAddresses().includes(input.address)) {
    replaceBrowserCdpLabAddresses([...browserCdpLabAddresses(), input.address])
    if (active) {
      await applyLabProxy(active.session)
    }
  }
  return getBrowserCdpLabStatus()
}

/** Open tabs lose the address at once, along with whatever they had loaded from it. */
export async function withdrawBrowserCdpLabAddress(address: string): Promise<BrowserCdpLabStatus> {
  replaceBrowserCdpLabAddresses(browserCdpLabAddresses().filter((one) => one !== address))
  const current = active?.session
  if (current) {
    for (const guest of webContents.getAllWebContents()) {
      if (guest.session === current && showsAddress(guest, address)) {
        void unloadPage(guest)
      }
    }
    try {
      await applyLabProxy(current)
    } finally {
      // Sockets already open would outlive the request check.
      await current.closeAllConnections()
    }
  }
  return getBrowserCdpLabStatus()
}

function showsAddress(guest: Electron.WebContents, address: string): boolean {
  return guest.mainFrame.framesInSubtree.some(
    (frame) => frame.origin === address || browserCdpLabAddress(frame.url) === address
  )
}

async function unloadPage(guest: Electron.WebContents): Promise<void> {
  const url = guest.getURL()
  if (allowsBrowserCdpLabRequest(guest.session, url, guest.id)) {
    // Only something inside it was withdrawn.
    guest.reload()
    return
  }
  await guest.loadURL('about:blank').catch(() => {})
  if (!guest.isDestroyed()) {
    reportBlockedPage(guest, url)
  }
}

/** Electron reports nothing for a page load it was told to cancel, and the tab would look idle. */
function reportBlockedPage(guest: Electron.WebContents, url: string): void {
  const { processId, routingId } = guest.mainFrame
  const text = browserCdpLabPageBlockedText(browserCdpLabAddress(url))
  guest.emit('did-fail-load', {}, 0, text, url, true, processId, routingId)
}

/**
 * WebRTC and WebTransport skip the request check, so everything goes to a port that does not
 * answer, except what is listed here. `<-loopback>` drops Chromium's own exceptions, which are wider.
 */
async function applyLabProxy(sess: Session): Promise<void> {
  let applied: readonly string[]
  do {
    applied = browserCdpLabAddresses()
    const allowed = applied.map((address) => {
      const { hostname, port, protocol } = new URL(address)
      return `${hostname}:${port || (protocol === 'https:' ? 443 : 80)}`
    })
    await sess.setProxy({
      mode: 'fixed_servers',
      proxyRules: '127.0.0.1:9',
      proxyBypassRules: ['<-loopback>', 'localhost', '127.0.0.1', '[::1]', ...allowed].join(';')
    })
  } while (applied !== browserCdpLabAddresses())
}

onBrowserCdpLabBlocked((guestId) => {
  const guest = webContents.fromId(guestId)
  if (guest) {
    sendBrowserCdpLabBlocked(guest, browserManager.getRendererContextForGuest(guestId))
  }
})

async function createLabProfile(): Promise<LabProfile> {
  const id = BROWSER_CDP_LAB_PROFILE_PREFIX + randomUUID()
  const profile: BrowserSessionProfile = {
    id,
    partition: id,
    scope: 'isolated',
    label: '직접 연결 실험실',
    source: null
  }
  const sess = session.fromPartition(id, { cache: false })
  const disable = markBrowserCdpLabSession(sess)
  installBrowserSessionPartitionPoliciesSync(profile, {
    certificateRequestGuard: false,
    downloads: 'deny',
    permissions: 'deny',
    userAgentExceptions: false
  })
  // Retired tabs remain fail-closed even while their renderers finish closing.
  holdBrowserSessionWebRequest(sess, 'onBeforeRequest', (details, answer) => {
    const { url, webContentsId: guestId } = details
    const pageLoad = details.resourceType === 'mainFrame' ? guestId : undefined
    if (pageLoad !== undefined) {
      forgetBlockedBrowserCdpLabAddresses(sess, pageLoad)
    }
    const cancel = !allowsBrowserCdpLabRequest(sess, url, guestId)
    answer({ cancel })
    const guest = cancel && pageLoad !== undefined ? webContents.fromId(pageLoad) : undefined
    if (guest) {
      reportBlockedPage(guest, url)
    }
  })
  await applyLabProxy(sess)
  return { profile, session: sess, disable }
}
