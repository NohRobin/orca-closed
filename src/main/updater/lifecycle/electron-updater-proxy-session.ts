import type { AuthInfo, Session } from 'electron'
import type { NetworkProxySettings } from '../../../shared/network/network-proxy'

export function prepareElectronUpdaterProxySession(
  _fallbackSettings?: NetworkProxySettings
): Session {
  throw new Error('Auto-updater is disabled in air-gapped builds.')
}

export async function applyProxyToElectronUpdaterSession(
  _settings: NetworkProxySettings
): Promise<void> {}

export function handleElectronUpdaterProxyLogin(
  _authInfo: AuthInfo,
  _callback: (username: string, password: string) => void
): void {}
