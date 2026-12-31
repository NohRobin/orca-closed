import { allowsBrowserCdpLabNavigation } from './browser-cdp-lab-session-policy'
import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import { browserManager } from '../../guest-lifecycle/manager/browser-manager'
import { CdpWsProxy } from '../transport/cdp-ws-proxy'
import { BrowserError } from '../../browser-error'
import { BrowserCdpLabTargetGuard } from './browser-cdp-lab-target-guard'
import { closeBrowserCdpLabHelper } from './browser-cdp-lab-helper'
import { interceptFileChooser, type FileChooserInterception } from '../input/guest-file-chooser'

const CONNECT_WINDOW_MS = 20_000

export class BrowserCdpLabLease {
  readonly name = `orca-lab-${randomUUID()}`
  readonly guard = new BrowserCdpLabTargetGuard()
  readonly endpoint: Promise<string>
  private readonly expires = Date.now() + CONNECT_WINDOW_MS
  private used = false
  private stopped = false
  private chooser: FileChooserInterception | undefined
  private readonly proxy: CdpWsProxy
  private readonly releaseGuest: () => void
  private readonly timer: ReturnType<typeof setTimeout>

  constructor(
    private readonly guest: WebContents,
    private readonly release: () => void
  ) {
    this.releaseGuest = browserManager.holdGuestActive(guest.id)
    guest.setWindowOpenHandler(({ url }) => {
      // Never opens; asking only records an address that is not allowed.
      allowsBrowserCdpLabNavigation(guest.session, url, guest.id)
      return { action: 'deny' }
    })
    this.proxy = new CdpWsProxy(
      guest,
      () => browserManager.holdPaintForCapture(guest.id),
      () => browserManager.guardUserFocusForAgentInput(guest.id),
      undefined,
      {
        canConnect: () => !this.stopped && !this.used && Date.now() < this.expires,
        connected: () => {
          this.used = true
          clearTimeout(this.timer)
        },
        stopped: () => this.stop(),
        guard: this.guard
      }
    )
    this.timer = setTimeout(() => this.stop(), CONNECT_WINDOW_MS)
    this.timer.unref()
    guest.once('destroyed', this.stop)
    guest.once('render-process-gone', this.stop)
    guest.on('did-navigate', this.stopOutsideLab)
    guest.on('did-start-navigation', this.watchLeaving)
    this.endpoint = this.start().catch(() => {
      this.stop()
      throw new BrowserError('browser_error', '직접 연결을 시작하지 못했습니다.')
    })
  }

  get ended(): boolean {
    return this.stopped
  }

  private readonly stopOutsideLab = (_event: unknown, url: string): void => {
    if (!allowsBrowserCdpLabNavigation(this.guest.session, url)) {
      this.stop()
    }
  }

  private readonly watchLeaving = (details: { isMainFrame: boolean }): void => {
    if (details.isMainFrame) {
      this.guard.pageLeaving()
    }
  }

  private async start(): Promise<string> {
    const endpoint = await this.proxy.start()
    const chooser = await interceptFileChooser(this.guest, undefined, { cancel: true })
    if (this.stopped) {
      await chooser.release()
      throw new Error('CDP lab lease was revoked')
    }
    this.chooser = chooser
    return endpoint
  }

  stop = (): void => {
    if (this.stopped) {
      return
    }
    this.stopped = true
    clearTimeout(this.timer)
    this.guest.off('destroyed', this.stop)
    this.guest.off('render-process-gone', this.stop)
    this.guest.off('did-navigate', this.stopOutsideLab)
    this.guest.off('did-start-navigation', this.watchLeaving)
    this.release()
    this.releaseGuest()
    void this.proxy.stop().catch(() => {})
    void this.chooser?.release().catch(() => {})
    if (this.used) {
      closeBrowserCdpLabHelper(this.name)
    }
  }
}
