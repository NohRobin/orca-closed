import { isWildcardBindHost } from '../navigation/browser-url'

export const BROWSER_CDP_LAB_PROFILE_PREFIX = 'cdp-lab-'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])
const PAGE_PROTOCOLS = new Set(['http:', 'https:'])
const REQUEST_PROTOCOLS = new Set([...PAGE_PROTOCOLS, 'ws:', 'wss:'])
// A comma right after a server, or before another one; elsewhere it is part of a path or query.
const COMMA_LIST = /^(?:https?:\/\/)?[^/?#,]+\/?,|,https?:\/\//i
// Also what keeps an address from meaning something else in Chromium's proxy bypass rules.
const EXACT_HOST = /^(?:[a-z0-9_][a-z0-9._-]*|\[[0-9a-f:]+\])$/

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

/** The web address a request goes to; a socket counts as the http(s) address that serves it. */
export function browserCdpLabAddress(url: string): string | null {
  const parsed = URL.parse(url)
  return parsed && REQUEST_PROTOCOLS.has(parsed.protocol)
    ? `${parsed.protocol.replace('ws', 'http')}//${parsed.host}`
    : null
}

function isAllowedUrl(
  url: string,
  protocols: ReadonlySet<string>,
  addresses: readonly string[]
): boolean {
  const parsed = URL.parse(url)
  return (
    parsed !== null &&
    protocols.has(parsed.protocol) &&
    (LOOPBACK_HOSTS.has(parsed.hostname) || addresses.includes(browserCdpLabAddress(url) ?? ''))
  )
}

/** A page the lab may drive. */
export function isBrowserCdpLabPageUrl(url: string, addresses: readonly string[]): boolean {
  return isAllowedUrl(url, PAGE_PROTOCOLS, addresses)
}

/** Anything a lab page may load, including a dev server's reload socket. */
export function isBrowserCdpLabRequestUrl(url: string, addresses: readonly string[]): boolean {
  return isAllowedUrl(url, REQUEST_PROTOCOLS, addresses)
}

export type BrowserCdpLabAddressInput =
  | { address: string }
  | { problem: 'invalid' | 'this-computer' | 'comma-list' }

/** One exact address a person typed: scheme, host and port. Never a pattern. */
export function parseBrowserCdpLabAddress(text: string): BrowserCdpLabAddressInput {
  const typed = text.trim()
  if (COMMA_LIST.test(typed)) {
    return { problem: 'comma-list' }
  }
  const url = URL.parse(typed.includes('://') ? typed : `http://${typed}`)
  if (
    !url ||
    // Someone who means a whole network would get one address of it.
    /^[\d.]+\/\d+$/.test(typed) ||
    !PAGE_PROTOCOLS.has(url.protocol) ||
    url.username ||
    url.password ||
    !EXACT_HOST.test(url.hostname) ||
    isWildcardBindHost(url.hostname)
  ) {
    return { problem: 'invalid' }
  }
  return LOOPBACK_HOSTS.has(url.hostname) ? { problem: 'this-computer' } : { address: url.origin }
}

export type BrowserCdpLabStatus = {
  /** Null while the lab is off. */
  profileId: string | null
  /** What a person allowed besides this computer, until Orca closes. */
  addresses: readonly string[]
  /** What lab tabs asked for and did not get. */
  blocked: string[]
}

export type BrowserCdpLabBlockedEvent = { browserPageId: string; blocked: string[] }
