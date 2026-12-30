import { dispatchBrowserCdpLabAction } from './browser-cdp-lab-dispatch'
import { defineMethod, notShared } from '../../core'
import { BrowserCdpLabAction } from '../../../../../shared/rpc-contract/browser/browser-cdp-lab-params'
import { BrowserError } from '../../../../browser/browser-error'
import { captureRemoteCliBrowserScope } from '../../../desktop-browser-bridge/remote-cli-browser-scope'

export const BROWSER_CDP_LAB_METHODS = [
  defineMethod({
    name: 'browser.tabCdp',
    ...notShared('workspace'),
    params: BrowserCdpLabAction,
    handler: async (params, { caller, callerScope, plugin }) => {
      if (
        caller?.kind !== 'local-cli' ||
        plugin ||
        (callerScope && callerScope.kind !== 'owner') ||
        captureRemoteCliBrowserScope().bridged
      ) {
        throw new BrowserError(
          'invalid_argument',
          '직접 연결 실험실은 이 컴퓨터의 Orca CLI에서만 사용할 수 있습니다.'
        )
      }
      return dispatchBrowserCdpLabAction(params)
    }
  })
]
