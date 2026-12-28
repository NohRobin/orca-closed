import { lookup } from 'node:dns/promises'
import {
  isHttpDefaultLocalHostname,
  isHttpDefaultLocalIpv6
} from '../../../shared/browser/navigation/http-default-local-host'
import { withTimeout } from '../../../shared/concurrency/promise-timeout-fallback'

/** Comma-separated hosts (or `*.suffix`) an administrator vouches for, e.g. an in-house public IP. */
export const INTERNAL_MODEL_HOSTS_ENV = 'ORCA_INTERNAL_MODEL_HOSTS'

const LOOKUP_TIMEOUT_MS = 2_000
const INTERNAL_SUFFIXES = ['.internal', '.intranet', '.lan', '.corp', '.localdomain', '.home.arpa']

export type HostAddressLookup = (hostname: string) => Promise<readonly string[]>

export const systemHostAddresses: HostAddressLookup = async (hostname) =>
  (await lookup(hostname, { all: true })).map(({ address }) => address)

function isPrivateAddress(address: string): boolean {
  return address.includes(':')
    ? isHttpDefaultLocalIpv6(address)
    : isHttpDefaultLocalHostname(address)
}

function isVouchedHost(hostname: string, list: string | undefined): boolean {
  return (list ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) =>
      entry.startsWith('*.') ? hostname.endsWith(entry.slice(1)) : hostname === entry
    )
}

/** Whether `url` stays inside the machine or company network; unknown names count as external. */
export async function isInternalModelUrl(
  url: string,
  env: Readonly<Record<string, string | undefined>>,
  resolveHost: HostAddressLookup = systemHostAddresses
): Promise<boolean> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false
  }
  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  if (!hostname) {
    return false
  }
  if (isVouchedHost(hostname, env[INTERNAL_MODEL_HOSTS_ENV])) {
    return true
  }
  if (hostname.includes(':') || /^[\d.]+$/.test(hostname)) {
    return isPrivateAddress(hostname)
  }
  if (
    !hostname.includes('.') ||
    isHttpDefaultLocalHostname(hostname) ||
    INTERNAL_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    return true
  }
  const addresses = await withTimeout(
    resolveHost(hostname).catch(() => []),
    LOOKUP_TIMEOUT_MS,
    []
  )
  return addresses.length > 0 && addresses.every(isPrivateAddress)
}
