import type { Session } from 'electron'
import {
  isBrowserCdpLabPageUrl,
  isBrowserCdpLabRequestUrl
} from '../../../../shared/browser/runtime/browser-cdp-lab'

const labSessions = new WeakMap<Session, { enabled: boolean }>()
const pageRevokers = new Map<string, () => void>()

/** The session stays marked once turned off, so its closing tabs reach nothing. */
export function markBrowserCdpLabSession(session: Session): () => void {
  const lab = { enabled: true }
  labSessions.set(session, lab)
  return () => {
    lab.enabled = false
  }
}

export function isBrowserCdpLabSession(session: Session): boolean {
  return labSessions.has(session)
}

export function allowsBrowserCdpLabNavigation(session: Session, url: string): boolean {
  const lab = labSessions.get(session)
  return !lab || (lab.enabled && isBrowserCdpLabPageUrl(url))
}

export function allowsBrowserCdpLabRequest(session: Session, url: string): boolean {
  const lab = labSessions.get(session)
  return !lab || (lab.enabled && isBrowserCdpLabRequestUrl(url))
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
