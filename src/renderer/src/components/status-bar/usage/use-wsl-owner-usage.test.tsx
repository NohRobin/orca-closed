// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'

const mocks = vi.hoisted(() => {
  const state: {
    distro: string | null
    settings: unknown
    statusBarVisible: boolean
    statusBarItems: string[] | undefined
    focused: boolean
    readUsageForRuntimeTarget: Mock
  } = {
    distro: null,
    settings: null,
    statusBarVisible: true,
    statusBarItems: undefined,
    focused: true,
    readUsageForRuntimeTarget: vi.fn()
  }
  return state
})

vi.mock('@/runtime/provider-accounts/ownership/use-active-account-owner', () => ({
  useActiveAccountOwner: () => ({ target: { kind: 'local' }, wslHostDistro: mocks.distro })
}))
vi.mock('@/attention/orca-window-foreground-focus', () => ({
  isOrcaWindowForegroundFocused: () => mocks.focused
}))
vi.mock('../../../store/index', async () => ({
  useAppStore: (await import('zustand')).create(() => ({
    get settings() {
      return mocks.settings
    },
    get statusBarVisible() {
      return mocks.statusBarVisible
    },
    get statusBarItems() {
      return mocks.statusBarItems
    },
    runtimeEnvironments: []
  }))
}))

const { useOwnerUsageRateLimits } = await import('./use-owner-usage-rate-limits')

function provider(id: ProviderRateLimits['provider'], usedPercent: number): ProviderRateLimits {
  return {
    provider: id,
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: 1,
    error: null,
    status: 'ok'
  }
}

const local = createEmptyRateLimitState({ claude: provider('claude', 11) })
// A fixed far-future deadline: the window is still active whenever this runs.

describe('WSL host owner usage', () => {
  beforeEach(() => {
    mocks.distro = null
    mocks.settings = null
    mocks.statusBarVisible = true
    mocks.statusBarItems = undefined
    mocks.focused = true
    mocks.readUsageForRuntimeTarget.mockReset().mockReturnValue(new Promise(() => {}))
    Object.assign(window, {
      api: {
        rateLimits: {
          readUsageForRuntimeTarget: mocks.readUsageForRuntimeTarget
        }
      }
    })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it("drops a distro reading taken for an account that isn't selected", async () => {
    mocks.distro = 'Arch'
    mocks.settings = {
      activeClaudeManagedAccountIdsByRuntime: { host: null, wsl: { Arch: 'current' } }
    }
    const reading = provider('claude', 66)
    mocks.readUsageForRuntimeTarget.mockResolvedValue({
      claude: { accountId: 'previous', reading }
    })
    const { result } = renderHook(() => useOwnerUsageRateLimits(local))
    await act(async () => {})
    expect(mocks.readUsageForRuntimeTarget).toHaveBeenCalled()
    expect(result.current.rateLimits.claude?.session).toBeNull()
  })

  it('fails closed when this client cannot read the distro', async () => {
    mocks.distro = 'Fedora'
    mocks.readUsageForRuntimeTarget.mockResolvedValue(null)
    const { result } = renderHook(() => useOwnerUsageRateLimits(local))
    await act(async () => {})
    expect(result.current.rateLimits.claude?.usageMetadata?.unverifiableOwner).toBe(true)
    expect(result.current.rateLimits.claude?.session).toBeNull()
  })

  it('queues a scoped refresh behind the same account in an automatic batch', async () => {
    mocks.distro = 'Debian'
    const automatic = Promise.withResolvers<unknown>()
    mocks.readUsageForRuntimeTarget.mockReturnValueOnce(automatic.promise).mockResolvedValue({
      claude: { accountId: null, reading: provider('claude', 61) }
    })
    const { result } = renderHook(() => useOwnerUsageRateLimits(local))
    let pending: Promise<void> | undefined
    await act(async () => {
      pending = result.current.refreshRemote?.(['claude'])
    })
    expect(mocks.readUsageForRuntimeTarget).toHaveBeenCalledTimes(1)

    await act(async () => {
      automatic.resolve({ claude: { accountId: null, reading: provider('claude', 24) } })
      await pending
    })
    expect(mocks.readUsageForRuntimeTarget).toHaveBeenLastCalledWith(
      { runtime: 'wsl', wslDistro: 'Debian' },
      ['claude'],
      true
    )
    expect(result.current.rateLimits.claude?.session?.usedPercent).toBe(61)
  })

  it('re-reads a provider whose reading main could not attribute', async () => {
    vi.useFakeTimers()
    mocks.distro = 'Void'
    mocks.readUsageForRuntimeTarget.mockResolvedValue({})
    const { result } = renderHook(() => useOwnerUsageRateLimits(local))
    await act(async () => {})
    expect(result.current.rateLimits.claude?.session).toBeNull()
    const reading = provider('claude', 44)
    mocks.readUsageForRuntimeTarget.mockResolvedValue({ claude: { accountId: null, reading } })
    await act(() => vi.advanceTimersByTimeAsync(6_000))
    expect(result.current.rateLimits.claude?.session?.usedPercent).toBe(44)
  })

  it('backs off re-reads of a provider main keeps failing to attribute', async () => {
    vi.useFakeTimers()
    mocks.distro = 'Nix'
    mocks.readUsageForRuntimeTarget.mockResolvedValue({})
    renderHook(() => useOwnerUsageRateLimits(local))
    await act(async () => {})
    const calls = (): number => mocks.readUsageForRuntimeTarget.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(5_100))
    expect(calls()).toBe(2)
    // The second retry waits 10 s, not 5 s.
    await act(() => vi.advanceTimersByTimeAsync(5_100))
    expect(calls()).toBe(2)
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(calls()).toBe(3)
  })
})
