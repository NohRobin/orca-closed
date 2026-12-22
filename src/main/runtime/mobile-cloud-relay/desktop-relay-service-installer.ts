import type { MobileRelayPairingProvider } from '../rpc/server/runtime-rpc-pairing-types'
import type { DesktopRelayService } from './desktop-relay-service'

type RelayProviderHost = {
  setMobileRelayPairingProvider(provider: MobileRelayPairingProvider | null): void
}

export type DesktopRelayServiceInstallerOptions = {
  runtimeRpc: RelayProviderHost
  whenNetworkReady: Promise<unknown>
  isFenced: () => boolean
  create: () => Promise<DesktopRelayService | null> | DesktopRelayService | null
  onInstalled: (service: DesktopRelayService) => void
}

export type DesktopRelayServiceInstaller = {
  ensure(): Promise<boolean>
  suspend(): void
  authChanged(): Promise<boolean>
}

export function createDesktopRelayServiceInstaller(
  _options: DesktopRelayServiceInstallerOptions
): DesktopRelayServiceInstaller {
  return {
    ensure: () => Promise.resolve(false),
    suspend: () => {},
    authChanged: () => Promise.resolve(false)
  }
}
