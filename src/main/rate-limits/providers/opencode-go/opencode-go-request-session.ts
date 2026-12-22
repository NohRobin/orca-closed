import type { Session } from 'electron'
import type { NetworkProxySettings } from '../../../../shared/network/network-proxy'

export const OPENCODE_BASE_URL = ''

export async function clearOpenCodeSessionCookies(_openCodeSession: Session): Promise<void> {}

export async function createOpenCodeRequestSession(
  _authCookies: { name: string; value: string }[],
  _networkProxySettings?: NetworkProxySettings
): Promise<Session> {
  throw new Error('External OpenCode Go usage polling is disabled in this build.')
}
