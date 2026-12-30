import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { runExpectingPageUrl } from '../../cdp/input/browser-expected-page-url'
import { runWithActionEffects, type ActionEffectsHost } from './agent-browser-action-effects'

vi.mock('electron', () => ({ ipcMain: { on: () => {} } }))

function withheldPage(): ActionEffectsHost & { read: () => unknown } {
  const url = 'http://127.0.0.1:8123/private'
  const guest = Object.assign(new EventEmitter(), {
    id: 42,
    getURL: () => url,
    getTitle: () => 'Sign in',
    isDestroyed: () => false,
    isLoading: () => false,
    isLoadingMainFrame: () => false,
    executeJavaScriptInIsolatedWorld: async () => true
  })
  const read = vi.fn(async () => ({ snapshot: 'private-value' }))
  return {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: reads in the effects collector are backed by the synthetic guest.
    guest: () => guest as unknown as WebContents,
    tabUrls: () => new Map(),
    loadError: () => null,
    withholdsPageText: () => true,
    hasDeltaBaseline: () => true,
    forgetDeltaBaseline: () => {},
    snapshotDelta: read,
    observePageEvents: () => () => {},
    admit: () => {},
    read
  }
}

describe('effect reporting for a credential page', () => {
  it.each([false, true])(
    'keeps the URL check and private text fence with skipEffects=%s',
    async (skipEffects) => {
      const host = withheldPage()
      const url = 'http://127.0.0.1:8123/private'
      const deliver = vi.fn(async () => ({ clicked: true }))
      await expect(
        runWithActionEffects(
          host,
          () => runExpectingPageUrl(`${url}/wrong`, 'page', () => [url], deliver),
          skipEffects
        )
      ).rejects.toMatchObject({ code: 'browser_expected_url_mismatch' })
      expect(deliver).not.toHaveBeenCalled()
      const result = await runWithActionEffects(
        host,
        () => runExpectingPageUrl(url, 'page', () => [url], deliver),
        skipEffects
      )
      expect(result).toMatchObject({ clicked: true, checkedUrl: url })
      expect(JSON.stringify(result)).not.toContain('private-value')
      expect(host.read).not.toHaveBeenCalled()
    }
  )
})
