import type { Session } from 'electron'
import { isPackagedRendererRequest } from './packaged-renderer-request'
import { getProxySessionApplicationReadiness, isProxySessionRetired } from './proxy-settings'

/** Hold requests until the session's newest proxy policy settles. */
export function installElectronProxyRequestGuard(proxySession: Session): void {
  let reportedBlock = false
  proxySession.webRequest.onBeforeRequest((details, callback) => {
    if (!isProxySessionRetired(proxySession) && isPackagedRendererRequest(details)) {
      if (details.resourceType === 'mainFrame') {
        const readiness = getProxySessionApplicationReadiness(proxySession)
        console.info('[proxy] Loading packaged renderer', {
          policy: typeof readiness !== 'boolean' ? 'pending' : readiness ? 'ready' : 'failed'
        })
      }
      callback({})
      return
    }
    const checkReadiness = (): void => {
      const readiness = getProxySessionApplicationReadiness(proxySession)
      if (typeof readiness === 'boolean') {
        if (!readiness && !reportedBlock) {
          console.warn('[proxy] Policy unavailable, request blocked', {
            resourceType: details.resourceType,
            localFile: details.url?.startsWith('file:') === true
          })
          reportedBlock = true
        } else if (readiness) {
          reportedBlock = false
        }
        callback(readiness ? {} : { cancel: true })
      } else {
        // A proxy edit can queue between the wait settling and this continuation.
        void readiness.then(checkReadiness)
      }
    }
    checkReadiness()
  })
}
