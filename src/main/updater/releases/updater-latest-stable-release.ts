import { PROTOCOL_VERSION } from '../../daemon/protocol/daemon-protocol-version'
import type { PlatformManifestStatus } from './updater-release-readiness'

export type LatestStableReleaseTagResult = {
  tag: string | null
  daemonProtocolHeldTag?: string
  notReadyTag?: string
}

export async function fetchLatestStableReleaseTag(
  _currentVersion: string,
  _runningDaemonProtocolVersion: number = PROTOCOL_VERSION,
  _options: {
    probeTagReadiness?: (tag: string, signal?: AbortSignal) => Promise<PlatformManifestStatus>
    skipDaemonProtocolHold?: boolean
    signal?: AbortSignal
  } = {}
): Promise<LatestStableReleaseTagResult> {
  return { tag: null }
}
