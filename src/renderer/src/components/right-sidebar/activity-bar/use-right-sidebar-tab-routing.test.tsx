// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { makeVisiblePendingWorktreeCreation } from '@/lib/workspace/creation/pending-worktree-creation.test-fixture'
import type { ActivityBarItem } from './activity-bar-buttons'
import { useRightSidebarTabRouting } from './use-right-sidebar-tab-routing'

const initial = useAppStore.getState()
afterEach(() => {
  cleanup()
  useAppStore.setState(initial, true)
})

const item = (id: ActivityBarItem['id']): ActivityBarItem => ({
  id,
  title: id,
  icon: () => null,
  shortcut: ''
})
const WORKSPACE_TABS = [item('explorer'), item('ports')]
const CREATION_TABS = [item('explorer')]

function mountRouting(visibleItems: ActivityBarItem[]): (items: ActivityBarItem[]) => void {
  const { rerender } = renderHook(
    (items: ActivityBarItem[]) =>
      useRightSidebarTabRouting({
        visibleItems: items,
        activeFolderWorkspaceKey: null,
        pluginSystemEnabled: false,
        pluginFetchStatus: 'ready',
        installedPluginTabKeys: new Set(),
        isBotPage: false
      }),
    { initialProps: visibleItems }
  )
  return rerender
}

function setCreationShown(shown: boolean): void {
  act(() =>
    useAppStore.setState({
      activeView: 'terminal',
      pendingWorktreeCreations: { c1: makeVisiblePendingWorktreeCreation('c1') },
      activePendingCreationId: shown ? 'c1' : null
    })
  )
}

const published = (): string | null => useAppStore.getState().rightSidebarEffectiveTab

it('keeps the tab published before creation instead of the creation strip fallback', () => {
  useAppStore.setState({ rightSidebarTab: 'ports' })
  const rerender = mountRouting(WORKSPACE_TABS)
  expect(published()).toBe('ports')

  setCreationShown(true)
  rerender(CREATION_TABS)
  expect(published()).toBe('ports')

  setCreationShown(false)
  rerender(WORKSPACE_TABS)
  expect(published()).toBe('ports')
})

it('publishes nothing when mounted during creation, then the shown tab once it ends', () => {
  useAppStore.setState({ rightSidebarTab: 'ports' })
  setCreationShown(true)
  mountRouting(CREATION_TABS)
  expect(published()).toBeNull()

  setCreationShown(false)
  expect(published()).toBe('explorer')
})

it('comes back to a bot page’s wiki tab after its full screen, and leads with the first tab otherwise', () => {
  const mountBotPage = (workspaceKey: string) =>
    renderHook(() =>
      useRightSidebarTabRouting({
        visibleItems: [item('bot-activity'), item('wiki')],
        activeFolderWorkspaceKey: workspaceKey,
        pluginSystemEnabled: false,
        pluginFetchStatus: 'ready',
        installedPluginTabKeys: new Set(),
        isBotPage: true
      })
    )
  const page = mountBotPage('folder:bot-1')
  expect(page.result.current.effectiveTab).toBe('bot-activity')
  act(() => page.result.current.selectActivityTab('wiki', false))
  page.unmount()

  expect(mountBotPage('folder:bot-2').result.current.effectiveTab).toBe('bot-activity')
  const again = mountBotPage('folder:bot-1')
  expect(again.result.current.effectiveTab).toBe('wiki')
  act(() => again.result.current.selectActivityTab('bot-activity', false))
  again.unmount()
  expect(mountBotPage('folder:bot-1').result.current.effectiveTab).toBe('bot-activity')
})
