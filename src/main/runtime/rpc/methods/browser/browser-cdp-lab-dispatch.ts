import type { BrowserCdpLabAction } from '../../../../../shared/rpc-contract/browser/browser-cdp-lab-params'
import { BrowserError } from '../../../../browser/browser-error'

type LabHandler = (params: BrowserCdpLabAction) => Promise<unknown>
let desktopHandler: LabHandler | undefined

export function registerBrowserCdpLabDesktopHandler(handler: LabHandler): void {
  desktopHandler = handler
}

export function dispatchBrowserCdpLabAction(params: BrowserCdpLabAction): Promise<unknown> {
  if (!desktopHandler) {
    throw new BrowserError(
      'invalid_argument',
      '직접 연결 실험실은 로컬 데스크톱 앱에서만 사용할 수 있습니다.'
    )
  }
  return desktopHandler(params)
}
