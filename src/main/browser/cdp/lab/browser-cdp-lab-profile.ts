import type { BrowserSessionProfile } from '../../../../shared/browser/workspaces/browser-workspace-types'
import { session, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  BROWSER_CDP_LAB_PROFILE_PREFIX,
  type BrowserCdpLabStatus
} from '../../../../shared/browser/runtime/browser-cdp-lab'
import { browserSessionRegistry } from '../../sessions/profiles/browser-session-registry'
import { installBrowserSessionPartitionPoliciesSync } from '../../sessions/partition-policies/browser-session-partition-policies'
import { holdBrowserSessionWebRequest } from '../../sessions/requests/browser-session-web-request-owner'
import {
  allowsBrowserCdpLabRequest,
  markBrowserCdpLabSession
} from './browser-cdp-lab-session-policy'

type LabProfile = { profile: BrowserSessionProfile; session: Session; disable: () => void }
let active: LabProfile | null = null
let starting: Promise<LabProfile> | null = null
const revoked = new Set<() => void>()

export function getBrowserCdpLabStatus(): BrowserCdpLabStatus {
  return active && { profileId: active.profile.id }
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
  holdBrowserSessionWebRequest(sess, 'onBeforeRequest', (details, answer) =>
    answer({ cancel: !allowsBrowserCdpLabRequest(sess, details.url) })
  )
  // WebRTC and WebTransport skip the request check. Chromium goes past a proxy for this computer
  // only, so anything else ends at a port that does not answer.
  await sess.setProxy({ mode: 'fixed_servers', proxyRules: '127.0.0.1:9' })
  return { profile, session: sess, disable }
}
