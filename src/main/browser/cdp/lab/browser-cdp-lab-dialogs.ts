import { setTimeout as delay } from 'node:timers/promises'
import type { WebContents } from 'electron'

const DIALOG_WORLD_ID = 1_987
const ANSWER_WITHIN_MS = 2_000

// Kept by title, so a dialog that moves on to its next case counts as a new one.
const NEW_DIALOG = `(() => {
  const text = (ids) => (ids ?? '').split(/\\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent)
  const open = new Map()
  for (const one of document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]')) {
    if (one.checkVisibility()) {
      open.set(one, JSON.stringify([
        one.getAttribute('aria-label'), text(one.getAttribute('aria-labelledby')),
        text(one.getAttribute('aria-describedby')), one.querySelector('h1,h2,h3,h4,h5,h6,legend')?.textContent
      ]))
    }
  }
  const known = globalThis.orcaLabDialogs
  globalThis.orcaLabDialogs = open
  return known !== undefined && [...open].some(([one, title]) => known.get(one) !== title)
})()`

/** Whether a dialog opened since this was last asked. Null when the page does not answer. */
export async function openedBrowserCdpLabDialog(guest: WebContents): Promise<boolean | null> {
  const waiting = new AbortController()
  try {
    return await Promise.race([
      guest
        .executeJavaScriptInIsolatedWorld(DIALOG_WORLD_ID, [{ code: NEW_DIALOG }])
        .then((opened: unknown) => opened === true),
      delay(ANSWER_WITHIN_MS, null, { signal: waiting.signal })
    ])
  } catch {
    return null
  } finally {
    waiting.abort()
  }
}
