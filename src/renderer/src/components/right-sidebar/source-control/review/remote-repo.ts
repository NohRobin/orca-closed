import type { HostedReviewProvider } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { normalizeForgeWebHost } from '../../../../../../shared/git/remotes/git-remote-host-alias'

export type ManualReviewProvider = Exclude<HostedReviewProvider, 'unsupported'>

export type RemoteRepoRef = {
  provider: ManualReviewProvider | null
  webBaseUrl: string
  path: string
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

function cleanPath(path: string): string | null {
  const parts = path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .map(decodeSegment)
  return parts.length >= 2 ? parts.join('/') : null
}

function normalizeProvider(
  provider: HostedReviewProvider | null | undefined
): ManualReviewProvider | null {
  return provider && provider !== 'unsupported' ? provider : null
}

function buildWebOrigin(protocol: string, host: string, hostname: string): string {
  return protocol === 'http:' || protocol === 'https:'
    ? `${protocol}//${host}`
    : `https://${hostname}`
}

export function parseRemoteRepo(
  remoteUrl: string,
  providerHint?: HostedReviewProvider | null
): RemoteRepoRef | null {
  const trimmed = remoteUrl.trim().replace(/^git\+/, '')
  if (!trimmed || /^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) {
    return null
  }

  const scpLike = !trimmed.includes('://')
    ? trimmed.match(/^(?:[^@/:]+@)?([^:\s/]+):([^\s]+?)(?:\.git)?$/)
    : null
  if (scpLike) {
    const host = normalizeForgeWebHost(scpLike[1])
    const path = cleanPath(scpLike[2])
    if (!path) {
      return null
    }
    return {
      provider: normalizeProvider(providerHint),
      path,
      webBaseUrl: `https://${host}/${encodePath(path)}`
    }
  }

  try {
    const url = new URL(trimmed)
    const protocol = url.protocol.toLowerCase()
    if (!['http:', 'https:', 'ssh:', 'git+ssh:', 'git:'].includes(protocol)) {
      return null
    }
    const host = normalizeForgeWebHost(url.hostname)
    const path = cleanPath(url.pathname)
    if (!path) {
      return null
    }
    return {
      provider: normalizeProvider(providerHint),
      path,
      webBaseUrl: `${buildWebOrigin(protocol, url.host, host).replace(/\/+$/, '')}/${encodePath(path)}`
    }
  } catch {
    return null
  }
}
