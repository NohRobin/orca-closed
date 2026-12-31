import type { Session } from 'electron'
import {
  browserCdpLabAddress,
  isBrowserCdpLabPageUrl,
  isBrowserCdpLabRequestUrl
} from '../../../../shared/browser/runtime/browser-cdp-lab'

const MAX_BLOCKED_PER_PAGE = 20

type Lab = { enabled: boolean; blocked: Map<number | undefined, Set<string>> }

const labSessions = new WeakMap<Session, Lab>()
const pageRevokers = new Map<string, () => void>()
// Kept in memory only: anything on disk could be changed by an agent.
let addresses: readonly string[] = []
let onBlocked: (guestId: number) => void = () => {}

export function browserCdpLabAddresses(): readonly string[] {
  return addresses
}

export function replaceBrowserCdpLabAddresses(next: readonly string[]): void {
  addresses = next
}

export function onBrowserCdpLabBlocked(listener: (guestId: number) => void): void {
  onBlocked = listener
}

/** The session stays marked once turned off, so its closing tabs reach nothing. */
export function markBrowserCdpLabSession(session: Session): () => void {
  const lab: Lab = { enabled: true, blocked: new Map() }
  labSessions.set(session, lab)
  return () => {
    lab.enabled = false
  }
}

export function isBrowserCdpLabSession(session: Session): boolean {
  return labSessions.has(session)
}

export function allowsBrowserCdpLabNavigation(
  session: Session,
  url: string,
  guestId?: number
): boolean {
  const lab = labSessions.get(session)
  return !lab || admit(lab, isBrowserCdpLabPageUrl(url, addresses), url, guestId)
}

export function allowsBrowserCdpLabRequest(
  session: Session,
  url: string,
  guestId?: number
): boolean {
  const lab = labSessions.get(session)
  return !lab || admit(lab, isBrowserCdpLabRequestUrl(url, addresses), url, guestId)
}

function admit(lab: Lab, allowed: boolean, url: string, guestId: number | undefined): boolean {
  if (!lab.enabled || allowed) {
    return lab.enabled
  }
  const address = browserCdpLabAddress(url)
  const blocked = lab.blocked.get(guestId) ?? new Set<string>()
  if (address && !blocked.has(address) && blocked.size < MAX_BLOCKED_PER_PAGE) {
    lab.blocked.set(guestId, blocked.add(address))
    if (guestId !== undefined) {
      onBlocked(guestId)
    }
  }
  return false
}

/** What one page, or without a page every one, asked for and still may not have. */
export function blockedBrowserCdpLabAddresses(session: Session, guestId?: number): string[] {
  const blocked = labSessions.get(session)?.blocked
  const found = guestId === undefined ? [...(blocked?.values() ?? [])] : [blocked?.get(guestId)]
  return [...new Set(found.flatMap((one) => [...(one ?? [])]))].filter(
    (address) => !addresses.includes(address)
  )
}

/** A page that moves on starts over. */
export function forgetBlockedBrowserCdpLabAddresses(session: Session, guestId: number): void {
  labSessions.get(session)?.blocked.delete(guestId)
}

export function registerBrowserCdpLabPage(page: string, revoke: () => void): () => void {
  pageRevokers.set(page, revoke)
  return () => {
    if (pageRevokers.get(page) === revoke) {
      pageRevokers.delete(page)
    }
  }
}

export function revokeBrowserCdpLabPage(page: string): void {
  pageRevokers.get(page)?.()
}
