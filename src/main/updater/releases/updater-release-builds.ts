import {
  normalizeTagToVersion,
  type ReleaseBuild,
  type ReleaseChannel
} from '../../../shared/updater/release-channel'
import { isValidVersion } from './updater-fallback'
import { UpdaterCodedError } from '../lifecycle/updater-coded-error'

export function rateLimitResetAtMs(_headers: Headers, _nowMs: number): number | null {
  return null
}

export function getReleaseDownloadUrlForRepo(_repo: string, _tag: string): string {
  throw new Error('External release downloads are disabled in this build.')
}

export async function listReleaseBuilds(
  _channel: ReleaseChannel,
  _platform: NodeJS.Platform = process.platform,
  _arch: string = process.arch
): Promise<ReleaseBuild[]> {
  return []
}

export async function listMainRepoReleaseBuildsUntil(
  _hasEnough: (builds: ReleaseBuild[]) => boolean,
  _platform: NodeJS.Platform = process.platform,
  _arch: string | undefined = undefined,
  _options?: { signal?: AbortSignal; requiredAsset?: string }
): Promise<ReleaseBuild[]> {
  return []
}

export type ResolvedTargetBuild = {
  tag: string
  version: string
  feedUrl: string
}

export function resolveTargetBuild(_channel: ReleaseChannel, tag: string): ResolvedTargetBuild {
  const version = normalizeTagToVersion(tag)
  if (!isValidVersion(version)) {
    throw new UpdaterCodedError('invalidReleaseTag', { tag })
  }
  throw new Error('External release downloads are disabled in this build.')
}
