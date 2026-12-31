import { registerBrowserCdpLabDesktopHandler } from '../../runtime/rpc/methods/browser/browser-cdp-lab-dispatch'
import { app, ipcMain } from 'electron'
import { isFullTrustUIRendererMainFrame } from '../ui'
import {
  allowBrowserCdpLabAddress,
  getBrowserCdpLabStatus,
  setBrowserCdpLabEnabled,
  withdrawBrowserCdpLabAddress
} from '../../browser/cdp/lab/browser-cdp-lab-profile'

const stopLab = (): void => {
  void setBrowserCdpLabEnabled(false)
}

export function registerBrowserCdpLabHandlers(): void {
  registerBrowserCdpLabDesktopHandler(async (params) => {
    const { runBrowserCdpLabAction } = await import('../../browser/cdp/lab/browser-cdp-lab-actions')
    return runBrowserCdpLabAction(params)
  })
  app.removeListener('before-quit', stopLab)
  app.on('before-quit', stopLab)
  // Only the app's own window: no command, remote client or web page reaches these.
  const handle = <T>(
    channel: string,
    isValid: (value: unknown) => value is T,
    run: (value: T) => unknown
  ): void => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (event, value: unknown) => {
      if (!isFullTrustUIRendererMainFrame(event) || !isValid(value)) {
        throw new Error('직접 연결 실험실은 앱의 설정 화면에서만 바꿀 수 있습니다.')
      }
      return run(value)
    })
  }
  const isText = (value: unknown): value is string => typeof value === 'string'
  handle(
    'browser:cdpLabStatus',
    (value): value is undefined => value === undefined,
    getBrowserCdpLabStatus
  )
  handle(
    'browser:cdpLabSetEnabled',
    (value): value is boolean => typeof value === 'boolean',
    setBrowserCdpLabEnabled
  )
  handle('browser:cdpLabAllowAddress', isText, allowBrowserCdpLabAddress)
  handle('browser:cdpLabWithdrawAddress', isText, withdrawBrowserCdpLabAddress)
}
