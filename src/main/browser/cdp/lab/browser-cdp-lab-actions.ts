import { webContents, type Session } from 'electron'
import type {
  BrowserCdpLabAction,
  BrowserCdpLabPageAction
} from '../../../../shared/rpc-contract/browser/browser-cdp-lab-params'
import {
  BROWSER_CDP_LAB_LOCAL_ONLY,
  isBrowserCdpLabPageUrl
} from '../../../../shared/browser/runtime/browser-cdp-lab'
import { browserManager } from '../../guest-lifecycle/manager/browser-manager'
import { BrowserError } from '../../browser-error'
import { assertNoJavaScriptDialog } from '../../agent-browser/command-queue/agent-browser-dialog-errors'
import {
  activeBrowserCdpLabSession,
  getBrowserCdpLabStatus,
  onBrowserCdpLabRevoked
} from './browser-cdp-lab-profile'
import { BrowserCdpLabLease } from './browser-cdp-lab-lease'
import { registerBrowserCdpLabPage } from './browser-cdp-lab-session-policy'
import { runBrowserCdpLabHelper } from './browser-cdp-lab-helper'

const leases = new Map<string, BrowserCdpLabLease>()
const pending = new Map<string, Promise<unknown>>()

onBrowserCdpLabRevoked(() => {
  for (const lease of leases.values()) {
    lease.stop()
  }
})

export function runBrowserCdpLabAction(params: BrowserCdpLabAction): Promise<unknown> {
  if (params.action === 'status') {
    const status = getBrowserCdpLabStatus()
    return Promise.resolve({ enabled: status !== null, ...status })
  }
  const active = activeBrowserCdpLabSession()
  const previous = pending.get(params.page)
  const operation = (previous?.catch(() => {}) ?? Promise.resolve())
    .then(() => deliver(params, active))
    .finally(() => {
      if (pending.get(params.page) === operation) {
        pending.delete(params.page)
      }
    })
  pending.set(params.page, operation)
  return operation
}

function deliver(params: BrowserCdpLabPageAction, active: Session | null): Promise<unknown> {
  if (!active || active !== activeBrowserCdpLabSession()) {
    throw new BrowserError(
      'invalid_argument',
      '직접 연결 실험실이 꺼져 있습니다. 사람이 Orca의 설정 › 일반 › 실험적에서 켜야 합니다.'
    )
  }
  const guestId = browserManager.getGuestWebContentsId(params.page)
  const guest = guestId === null ? null : webContents.fromId(guestId)
  if (!guest || guest.isDestroyed() || guest.getType() !== 'webview' || guest.session !== active) {
    throw new BrowserError(
      'invalid_argument',
      '직접 연결은 실험실 프로필로 연 탭에서만 됩니다. 평소 프로필의 탭에는 연결하지 않습니다.'
    )
  }
  if (!isBrowserCdpLabPageUrl(guest.getURL())) {
    leases.get(params.page)?.stop()
    throw new BrowserError('invalid_argument', BROWSER_CDP_LAB_LOCAL_ONLY)
  }
  assertNoJavaScriptDialog(guest.id, params.page, () => {})
  let lease = leases.get(params.page)
  if (!lease) {
    if (params.action !== 'snapshot') {
      throw new BrowserError(
        'invalid_argument',
        '직접 연결이 없거나 끝났습니다. snapshot부터 다시 실행하세요.'
      )
    }
    const activeLease = new BrowserCdpLabLease(guest, () => {
      unregister()
      leases.delete(params.page)
    })
    const unregister = registerBrowserCdpLabPage(params.page, activeLease.stop)
    leases.set(params.page, activeLease)
    lease = activeLease
  }
  return runBrowserCdpLabHelper(lease, params)
}
