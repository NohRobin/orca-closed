// @vitest-environment happy-dom
import { act } from 'react'
import { cleanup, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'

import { useAppStore } from '@/store'
import { makeBot } from '../automations/automations-page-fixtures'
import type { Bot } from '../../../../shared/bot-types'

import type { NativeChatHarnessSwitchControl } from '../native-chat/session/options/structured/use-native-chat-harness-switch'

import { useBotChatHarnessSwitch } from './bot-chat-switch'

const switchTo = vi.hoisted(() => vi.fn(async () => true))
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }))
const bots = vi.hoisted((): { page: Bot | null } => ({ page: null }))
vi.mock('sonner', () => ({ toast }))
vi.mock('./bot-workspace', () => ({ useBotForWorkspace: () => bots.page }))
vi.mock('../native-chat/session/options/structured/use-native-chat-harness-switch', () => ({
  useNativeChatHarnessSwitch: (): NativeChatHarnessSwitchControl => ({
    activeAgent: 'opencode',
    pendingSwitch: null,
    selectedAgent: 'opencode',
    switching: false,
    switchTo
  })
}))

const HOME = 'home-session'
const bot = makeBot({
  id: 'bot-builder',
  name: 'Bot Builder',
  folderWorkspaceId: 'fw-bot-builder',
  agent: 'opencode',
  chatSessionId: HOME
})

function useSwitch(sessionId: string) {
  return useBotChatHarnessSwitch('folder:fw-bot-builder', {
    sessionId,
    target: { kind: 'local' },
    activeAgent: 'opencode',
    transportEnabled: true
  })
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <ConfirmationDialogProvider>{children}</ConfirmationDialogProvider>
)

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  bots.page = bot
  const settings = { ...useAppStore.getState().settings!, skipBotAgentSwitchConfirm: false }
  useAppStore.setState({
    settings,
    updateSettings: async (updates) => {
      useAppStore.setState((state) => ({ settings: { ...state.settings!, ...updates } }))
    }
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe("switching the agent in a bot's Home Chat", () => {
  it('asks first: Cancel and Esc keep the agent, Don’t ask again skips the next ask', async () => {
    const { result } = renderHook(() => useSwitch(HOME), { wrapper })
    const user = userEvent.setup()
    const pick = (): Promise<boolean> => result.current.harnessSwitch!.switchTo('claude')

    let cancelled!: Promise<boolean>
    act(() => {
      cancelled = pick()
    })
    expect(await screen.findByText(/Switch Bot Builder to /)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await expect(cancelled).resolves.toBe(false)

    let escaped!: Promise<boolean>
    act(() => {
      escaped = pick()
    })
    await screen.findByText(/Switch Bot Builder to /)
    await user.keyboard('{Escape}')
    await expect(escaped).resolves.toBe(false)
    expect(switchTo).not.toHaveBeenCalled()

    let confirmed!: Promise<boolean>
    act(() => {
      confirmed = pick()
    })
    await screen.findByText(/Switch Bot Builder to /)
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: /^Switch to / }))
    await expect(confirmed).resolves.toBe(true)
    expect(switchTo).toHaveBeenCalledWith('claude', undefined, undefined)
    await waitFor(() =>
      expect(useAppStore.getState().settings?.skipBotAgentSwitchConfirm).toBe(true)
    )

    await act(async () => {
      await expect(pick()).resolves.toBe(true)
    })
    expect(screen.queryByText(/Switch Bot Builder to /)).toBeNull()
    expect(switchTo).toHaveBeenCalledTimes(2)
  })
})

describe("switching the agent in a bot's side chat or Slack thread", () => {})
