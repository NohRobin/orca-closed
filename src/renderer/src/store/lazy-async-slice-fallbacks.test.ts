import { describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand'
import type { AppState } from './types'
import { createBrowserSlice } from './slices/browser/create-browser-slice'
import { createEditorSlice } from './slices/editor/create-editor-slice'

const chunks = vi.hoisted(() => {
  const calls: string[] = []
  return { fail: true, calls }
})
const loadChunk = <T>(actions: T): T => {
  if (chunks.fail) {
    throw new Error('Failed to fetch dynamically imported module')
  }
  return actions
}

vi.mock('./slices/browser/browser-async-actions', () =>
  loadChunk({
    createBrowserAsyncActions: () => ({
      fetchBrowserSessionProfiles: async () => void chunks.calls.push('browser')
    })
  })
)
vi.mock('./slices/editor/editor-async-actions', () =>
  loadChunk({
    createEditorAsyncActions: () => ({
      activateMarkdownLink: async () => void chunks.calls.push('editor')
    })
  })
)

describe('deferred best-effort slice actions', () => {
  it('resolve without rejecting when their chunk fails to load, then run once it loads', async () => {
    const store = createStore<AppState>()(
      (...args) =>
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the test calls only these slices' deferred actions.
        ({
          ...createBrowserSlice(...args),
          ...createEditorSlice(...args)
        }) as AppState
    )
    const callAll = () =>
      Promise.all([
        store.getState().fetchBrowserSessionProfiles(),
        store.getState().activateMarkdownLink('https://example.com', {
          sourceFilePath: '/repo/README.md',
          worktreeId: 'wt',
          worktreeRoot: '/repo'
        })
      ])

    await expect(callAll()).resolves.toEqual([undefined, undefined])
    expect(chunks.calls).toEqual([])

    chunks.fail = false
    await callAll()
    expect(chunks.calls).toEqual(['browser', 'editor'])
  })
})
