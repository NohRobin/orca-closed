import {
  WINDOWS_ARM64_UPDATE_CHANNEL,
  WINDOWS_X64_UPDATE_CHANNEL
} from '../../../shared/updater/release-channel'
import type { RemoteServerUpdateInstallMode } from '../../../shared/remote-runtime/host-catalog/remote-server-update'
import { isWindowsArm64 } from '../../windows-arm64'

export const FETCH_TIMEOUT_MS = 5000
export const ORCA_SERVER_SHA256SUMS_ASSET = 'orca-server-sha256sums.txt'

export function getReleaseDownloadUrl(_tag: string): string {
  throw new Error('External release downloads are disabled in this build.')
}

export function getPlatformManifestName(): string {
  if (process.platform === 'darwin') {
    return 'latest-mac.yml'
  }
  if (process.platform === 'linux') {
    return process.arch === 'x64' ? 'latest-linux.yml' : `latest-linux-${process.arch}.yml`
  }
  if (isWindowsArm64()) {
    return `${WINDOWS_ARM64_UPDATE_CHANNEL}.yml`
  }
  return `${WINDOWS_X64_UPDATE_CHANNEL}.yml`
}

type ReleaseReadiness = 'ready' | 'not-ready' | 'unavailable'

export type PlatformManifestStatus = {
  readiness: ReleaseReadiness
  daemonProtocolVersion: number | null
}

type ReleaseHeadResponse = { statusCode: number; redirectUrl?: string }

export function requestReleaseHead(
  _assetUrl: string,
  _redirect: 'manual' | 'follow' = 'manual',
  _signal?: AbortSignal
): Promise<ReleaseHeadResponse | null> {
  return Promise.resolve(null)
}

export function isLinuxHeadlessServerTarget(target: {
  hostPlatform?: NodeJS.Platform
  installMode?: RemoteServerUpdateInstallMode
}): boolean {
  return target.hostPlatform === 'linux' && target.installMode === 'supervised-headless-serve'
}

export async function probeRemoteServerTagReadiness(
  _tag: string,
  _target: { hostPlatform?: NodeJS.Platform; installMode?: RemoteServerUpdateInstallMode },
  _signal?: AbortSignal
): Promise<PlatformManifestStatus> {
  return { readiness: 'unavailable', daemonProtocolVersion: null }
}

export async function getPlatformManifestStatus(
  _tag: string,
  _signal?: AbortSignal
): Promise<PlatformManifestStatus> {
  return { readiness: 'unavailable', daemonProtocolVersion: null }
}
