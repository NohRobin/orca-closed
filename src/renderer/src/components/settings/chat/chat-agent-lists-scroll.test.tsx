// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { ChatAgentLaunchSettings } from './ChatAgentLaunchSettings'
import { ChatPermissionSetting } from './ChatPermissionSetting'

const { mockState, useAppStoreMock, chatProviderState } = vi.hoisted(() => {
  const mockState = {
    settingsSearchQuery: '',
    openSettingsTarget: () => {},
    ensureNativeDetectedAgents: async () => []
  }
  const useAppStoreMock = Object.assign(
    (selector?: (state: typeof mockState) => unknown) =>
      selector ? selector(mockState) : mockState,
    { getState: () => mockState }
  )
  const agents: string[] = []
  return {
    mockState,
    useAppStoreMock,
    chatProviderState: { agents }
  }
})

vi.mock('@/store/index', () => ({ useAppStore: useAppStoreMock }))
vi.mock('@/store', () => ({ useAppStore: useAppStoreMock }))
vi.mock('@/store/retained-views/app-state-view', () => ({
  useAppStateValue: (selector: (state: typeof mockState) => unknown) => selector(mockState)
}))
vi.mock('@/store/slices/runtime-status/views/use-runtime-status-view', () => ({
  useAppStoreWithHostStatuses: () => ''
}))
vi.mock('@/lib/agent-session/launch/inventory/host-chat-program-acquisition', () => ({
  useChatProgramFacts: () => {}
}))
vi.mock('./use-chat-permission-settings', () => ({
  useChatPermissionSettings: () => ({ capability: 'supported', settings: null })
}))

vi.mock('@/runtime/native-chat/agent-catalogs/chat-provider-agents', () => ({
  chatProviderAgents: () => chatProviderState.agents,
  managedRuntimeChatAgents: () => new Set<string>(),
  useHostStructuredAgentsVersion: () => 0
}))

const allCatalogAgents = getAgentCatalog().map((agent) => agent.id)
chatProviderState.agents = allCatalogAgents

afterEach(() => {
  cleanup()
  chatProviderState.agents = allCatalogAgents
})

const settings: GlobalSettings = {
  ...getDefaultSettings('/tmp/fixture-home'),
  nativeChatPermissionMode: 'ask'
}

// Settings rows can wrap other rows (a searchable setting is one); only leaf rows are list rows.
function leafRows(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-settings-row]')].filter(
    (row) => row.querySelector('[data-settings-row]') === null
  )
}

it('shows permissions for the closed-network agents below the header', () => {
  const { container } = render(
    <SettingsGroup title="Behavior">
      <ChatPermissionSetting settings={settings} updateSettings={() => {}} forceVisible />
    </SettingsGroup>
  )
  expect(container.querySelector('[data-settings-scroll-rows]')).toBeNull()
  const [header, ...agentRows] = leafRows(container)
  expect(header.textContent).toContain('Permissions for new chats')
  expect(agentRows.map((row) => row.textContent?.trim())).toEqual([
    'Claude—',
    'OpenCode—',
    'OpenCode 2—'
  ])
})

it('shows the default launch mode for each closed-network agent', () => {
  const { container } = render(
    <TooltipProvider>
      <ChatAgentLaunchSettings settings={settings} updateSettings={() => {}} />
    </TooltipProvider>
  )
  expect(container.querySelector('[data-settings-scroll-rows]')).toBeNull()
  expect(leafRows(container).map((row) => row.firstElementChild?.textContent)).toEqual([
    'Claude',
    'Claude Agent Teams',
    'OpenCode 2',
    'OpenCode'
  ])
})

it('omits launch settings for a provider removed from the closed-network build', () => {
  chatProviderState.agents = ['gemini']
  const { container } = render(
    <TooltipProvider>
      <ChatAgentLaunchSettings settings={settings} updateSettings={() => {}} />
    </TooltipProvider>
  )
  expect(container.querySelector('[data-settings-scroll-rows]')).toBeNull()
  expect(leafRows(container)).toHaveLength(0)
})
