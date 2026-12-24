import type { WebContents } from 'electron'
import type { BrowserSnapshotResult } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import { isRecord } from '../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import { ellipsizeCodeUnits } from '../../../../shared/text/surrogate-safe-text-slice'
import { BrowserError } from '../../browser-error'
import { readRemoteCliAdmittedPage } from '../../routing/input-ownership/remote-cli-page-admission'

// Clear of the worlds listed in agent-browser-snapshot-dom-fallback and its own 1209.
const SNAPSHOT_SCOPE_WORLD_ID = 1_210
const SCOPE_PROBE_TIMEOUT_MS = 500
const MAX_NOTICES = 5
const MAX_NOTICE_CHARS = 200

// Dialogs, alerts and statuses the scoped tree leaves out; an agent must not miss them.
const OUTSIDE_NOTICES_PROBE = `(scopeSelector, maxItems, maxChars) => {
  let scope = null;
  try { scope = document.querySelector(scopeSelector); } catch {}
  const found = [];
  const seen = [];
  for (const el of document.querySelectorAll(
    'dialog[open], [role="dialog"], [role="alertdialog"], [role="alert"], [role="status"], [aria-live="assertive"]'
  )) {
    if (scope && (scope.contains(el) || el.contains(scope))) continue;
    if (seen.some((parent) => parent.contains(el))) continue;
    if (el.closest('[inert], [aria-hidden="true"], [hidden]')) continue;
    if (!el.checkVisibility?.({ visibilityProperty: true })) continue;
    const text = (el.innerText ?? '').slice(0, maxChars * 4).replace(/\\s+/g, ' ').trim();
    if (!text) continue;
    seen.push(el);
    found.push({ role: el.getAttribute('role') ?? (el.localName === 'dialog' ? 'dialog' : 'alert'), text });
    if (found.length >= maxItems) break;
  }
  return found;
}`

/** agent-browser 0.39's refusal of a \`snapshot -s\` selector that is not on the page. */
export function isSnapshotScopeMissing(error: unknown): boolean {
  return (
    error instanceof BrowserError &&
    /^Selector '.*' did not match any element$/s.test(error.message)
  )
}

/** agent-browser lists every ref of the page; keep the ones the returned tree shows. */
export function refsShownInTree(
  snapshot: BrowserSnapshotResult['snapshot'],
  refs: unknown
): unknown {
  if (typeof snapshot !== 'string' || !isRecord(refs)) {
    return refs
  }
  const shown = new Set([...snapshot.matchAll(/\bref=(e\d+)\b/g)].map((match) => match[1]))
  return Object.fromEntries(Object.entries(refs).filter(([ref]) => shown.has(ref)))
}

export async function readNoticesOutsideScope(
  wc: WebContents,
  selector: string,
  isStale: () => boolean
): Promise<string[]> {
  if (wc.isDestroyed() || wc.isLoadingMainFrame()) {
    return []
  }
  const code = `(${OUTSIDE_NOTICES_PROBE})(${JSON.stringify(selector)}, ${MAX_NOTICES}, ${MAX_NOTICE_CHARS})`
  const raw: unknown = await readRemoteCliAdmittedPage(wc.id, () =>
    withTimeout(
      wc.executeJavaScriptInIsolatedWorld(SNAPSHOT_SCOPE_WORLD_ID, [{ code }]).catch(() => null),
      SCOPE_PROBE_TIMEOUT_MS,
      null
    )
  )
  if (!Array.isArray(raw) || isStale()) {
    return []
  }
  return raw.flatMap((entry: unknown) =>
    isRecord(entry) && typeof entry.role === 'string' && typeof entry.text === 'string'
      ? [`${entry.role} ${JSON.stringify(ellipsizeCodeUnits(entry.text, MAX_NOTICE_CHARS))}`]
      : []
  )
}
