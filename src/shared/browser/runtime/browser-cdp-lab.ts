export const BROWSER_CDP_LAB_PROFILE_PREFIX = 'cdp-lab-'
export const BROWSER_CDP_LAB_LOCAL_ONLY =
  '실험실 직접 연결은 이 컴퓨터의 개발 서버(localhost, 127.0.0.1)에서만 됩니다.'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])
const PAGE_PROTOCOLS = new Set(['http:', 'https:'])
const REQUEST_PROTOCOLS = new Set([...PAGE_PROTOCOLS, 'ws:', 'wss:'])

export function isBrowserCdpLabPartition(partition: string): boolean {
  return partition.startsWith(BROWSER_CDP_LAB_PROFILE_PREFIX)
}

/** A lab tab outliving its profile must not fall back to the partition of the usual one. */
export function partitionWithoutProfile(
  profileId: string | null | undefined,
  defaultPartition: string
): string {
  return profileId && isBrowserCdpLabPartition(profileId) ? profileId : defaultPartition
}

function isLoopbackUrl(url: string, protocols: ReadonlySet<string>): boolean {
  const parsed = URL.parse(url)
  return parsed !== null && protocols.has(parsed.protocol) && LOOPBACK_HOSTS.has(parsed.hostname)
}

/** A page the lab may drive. */
export function isBrowserCdpLabPageUrl(url: string): boolean {
  return isLoopbackUrl(url, PAGE_PROTOCOLS)
}

/** Anything a lab page may load, including a dev server's reload socket. */
export function isBrowserCdpLabRequestUrl(url: string): boolean {
  return isLoopbackUrl(url, REQUEST_PROTOCOLS)
}

export type BrowserCdpLabStatus = { profileId: string } | null
