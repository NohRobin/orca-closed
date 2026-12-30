import { registerBrowserCdpLabDesktopHandler } from '../../runtime/rpc/methods/browser/browser-cdp-lab-dispatch'
import { app, ipcMain } from 'electron'
import { isFullTrustUIRendererMainFrame } from '../ui'
import {
  getBrowserCdpLabStatus,
  setBrowserCdpLabEnabled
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
  ipcMain.removeHandler('browser:cdpLabStatus')
  ipcMain.removeHandler('browser:cdpLabSetEnabled')
  ipcMain.handle('browser:cdpLabStatus', (event) =>
    isFullTrustUIRendererMainFrame(event) ? getBrowserCdpLabStatus() : null
  )
  ipcMain.handle('browser:cdpLabSetEnabled', (event, enabled: unknown) => {
    if (!isFullTrustUIRendererMainFrame(event) || typeof enabled !== 'boolean') {
      throw new Error('직접 연결 실험실은 앱의 설정 화면에서만 바꿀 수 있습니다.')
    }
    return setBrowserCdpLabEnabled(enabled)
  })
}
