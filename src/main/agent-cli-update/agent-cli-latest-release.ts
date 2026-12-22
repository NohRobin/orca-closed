import { isMuslHost } from '../node-runtime/linux-libc-probe'
import { invalidateMiseTools } from './agent-cli-mise-tool'
import { invalidateSystemPackages } from './agent-cli-system-package'
import type { AgentCliLookupResult } from './agent-cli-cached-lookup'

export type AgentCliReleaseSource =
  | { kind: 'claude' }
  | { kind: 'claude-npm' }
  | { kind: 'npm'; package: string }
  | { kind: 'homebrew-cask'; cask: string }
  | { kind: 'homebrew-formula'; formula: string }
  | { kind: 'github'; repo: string; tagPrefix: string }
  | { kind: 'acp-registry'; id: string }
  | { kind: 'agy' }

export const RELEASE_LOOKUP_TIMEOUT_MS = 10_000

export function invalidateAgentCliReleaseCache(): void {
  invalidateMiseTools()
  invalidateSystemPackages()
}

export function agyManifestPlatform(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  musl: boolean = isMuslHost()
): string | null {
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) {
    return `darwin-${arch}`
  }
  if (platform === 'linux' && !musl && (arch === 'arm64' || arch === 'x64')) {
    return `linux-${arch}`
  }
  return platform === 'win32' && arch === 'x64' ? 'win32-x64' : null
}

export async function latestAgentCliRelease(
  _source: AgentCliReleaseSource
): Promise<string | null> {
  return null
}

export async function latestAgentCliReleaseWithFreshness(
  _source: AgentCliReleaseSource
): Promise<AgentCliLookupResult<string>> {
  return { value: null, fresh: false }
}
