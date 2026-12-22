import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { fetchActiveClaudeRateLimits } from '../providers/claude/claude-active-usage-fetch'
import { fetchOpenCodeGoUsage } from '../providers/opencode-go/opencode-go-usage-source-selection'
import { RateLimitService } from './rate-limit-service'

const { unavailable } = vi.hoisted(() => ({
  unavailable:
    (provider: ProviderRateLimits['provider']) => async (): Promise<ProviderRateLimits> => ({
      provider,
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: null,
      status: 'unavailable'
    })
}))

vi.mock('../providers/claude/claude-active-usage-fetch', () => ({
  fetchActiveClaudeRateLimits: vi.fn()
}))
vi.mock('../providers/opencode-go/opencode-go-usage-source-selection', () => ({
  fetchOpenCodeGoUsage: vi.fn()
}))

const start = Date.parse('2026-11-22T12:00:00Z')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
  vi.mocked(fetchActiveClaudeRateLimits).mockReset().mockImplementation(unavailable('claude'))
  vi.mocked(fetchOpenCodeGoUsage).mockReset().mockImplementation(unavailable('opencode-go'))
})

afterEach(() => {
  vi.useRealTimers()
})

function reading(
  provider: ProviderRateLimits['provider'],
  usedPercent: number
): ProviderRateLimits {
  return {
    provider,
    session: { usedPercent, windowMinutes: 300, resetsAt: null, resetDescription: null },
    weekly: null,
    updatedAt: Date.now(),
    error: null,
    status: 'ok'
  }
}

it('publishes local usage without a window activation and limits repeated owner returns', async () => {
  let usedPercent = 10
  vi.mocked(fetchOpenCodeGoUsage).mockImplementation(async () =>
    reading('opencode-go', usedPercent)
  )
  const service = new RateLimitService()
  let published: RateLimitState | undefined
  let focused = true
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    isFocused: () => focused,
    webContents: {
      send: (_channel: string, state: RateLimitState) => {
        published = state
      }
    }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: attach uses only the window methods above.
  service.attach(window as unknown as BrowserWindow)

  try {
    expect((await service.refresh()).opencodeGo?.session?.usedPercent).toBe(10)

    usedPercent = 60
    vi.setSystemTime(start + 360_000)
    await expect(service.refreshOnOwnerReturn()).resolves.toBeUndefined()
    expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(60)
    await vi.waitFor(() => expect(published?.opencodeGo?.session?.usedPercent).toBe(60))

    usedPercent = 80
    // An unwatched return stamps the interval while leaving the stale reading eligible for refresh.
    focused = false
    vi.setSystemTime(start + 720_000)
    await service.refreshOnOwnerReturn()
    focused = true
    vi.setSystemTime(start + 780_000)
    await service.refreshOnOwnerReturn()
    expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(60)

    vi.setSystemTime(start + 1_020_000)
    await service.refreshOnOwnerReturn()
    expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(80)

    usedPercent = 90
    focused = false
    vi.setSystemTime(start + 1_680_000)
    await service.refreshOnOwnerReturn()
    focused = true
    vi.setSystemTime(start + 1_380_000)
    await service.refreshOnOwnerReturn()
    expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(90)

    usedPercent = 95
    vi.setSystemTime(start + 1_680_000)
    await service.refreshOnOwnerReturn()
    expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(95)
  } finally {
    service.stop()
  }
})

function claudeFailure(error: string, retryAtMs?: number): ProviderRateLimits {
  return {
    provider: 'claude',
    session: null,
    weekly: null,
    updatedAt: Date.now(),
    error,
    status: 'error',
    ...(retryAtMs === undefined
      ? {}
      : { usageMetadata: { failureKind: 'rate-limited', retryAtMs } })
  }
}

it('starts Claude backoff when a hold expires during full refresh preparation', async () => {
  const service = new RateLimitService()
  const claude = vi.mocked(fetchActiveClaudeRateLimits)
  const keyPrepared = Promise.withResolvers<string>()
  const preparingConfig = Promise.withResolvers<void>()
  const resolveOpenCodeKey = vi.fn(async () => '')
  service.setOpenCodeGoConfigResolver(
    () => ({ sessionCookie: '', workspaceIdOverride: '' }),
    resolveOpenCodeKey
  )

  try {
    claude.mockImplementation(async () => claudeFailure('Initial failure'))
    expect((await service.refresh()).claude?.error).toBe('Initial failure')

    const holdUntil = start + 310_000
    vi.setSystemTime(start + 1_000)
    claude.mockImplementation(async () => claudeFailure('Rate limited', holdUntil))
    expect((await service.refreshIfStale()).claude?.usageMetadata?.retryAtMs).toBe(holdUntil)

    vi.setSystemTime(start + 300_000)
    resolveOpenCodeKey.mockImplementationOnce(() => {
      preparingConfig.resolve()
      return keyPrepared.promise
    })
    const activation = service.refreshIfStale()
    await preparingConfig.promise
    vi.setSystemTime(holdUntil)
    claude.mockImplementation(async () => claudeFailure('Full read failed'))
    keyPrepared.resolve('')
    expect((await activation).claude?.error).toBe('Full read failed')

    claude.mockImplementation(async () => reading('claude', 72))
    vi.setSystemTime(start + 311_000)
    expect((await service.refreshIfStale()).claude?.error).toBe('Full read failed')

    vi.setSystemTime(start + 429_000)
    expect((await service.refreshIfStale()).claude?.error).toBe('Full read failed')

    vi.setSystemTime(start + 430_000)
    expect((await service.refreshIfStale()).claude?.session?.usedPercent).toBe(72)
  } finally {
    keyPrepared.resolve('')
    service.stop()
  }
})

it('skips disabled OpenCode Go usage, aborts an in-flight read on disable, and resumes when re-enabled', async () => {
  const service = new RateLimitService()
  let opencodeEnabled = false
  const openCodeConfig = vi.fn(() => ({ sessionCookie: '', workspaceIdOverride: '' }))
  service.setOpenCodeGoConfigResolver(openCodeConfig, async () => '')
  service.setProviderUsagePolicyResolver((provider) =>
    provider === 'opencode-go' && !opencodeEnabled ? 'disabled' : 'enabled'
  )
  vi.mocked(fetchActiveClaudeRateLimits).mockImplementation(async () => reading('claude', 36))

  try {
    const initial = await service.refresh()
    expect(initial.opencodeGo?.status).toBe('unavailable')
    expect(initial.claude?.session?.usedPercent).toBe(36)
    expect(openCodeConfig).not.toHaveBeenCalled()
    expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

    // Re-enabling OpenCode Go with no viewer schedules no network request until refreshed or watched.
    opencodeEnabled = true
    service.reconcileProviderUsage()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchOpenCodeGoUsage).not.toHaveBeenCalled()

    // Disabling OpenCode Go mid-flight aborts its request signal and discards any late result without stopping Claude.
    const started = Promise.withResolvers<AbortSignal | undefined>()
    const pendingOpenCode = Promise.withResolvers<ProviderRateLimits>()
    vi.mocked(fetchOpenCodeGoUsage).mockImplementationOnce((options) => {
      started.resolve(options?.signal)
      return pendingOpenCode.promise
    })
    const inFlight = service.refresh()
    const signal = await started.promise
    opencodeEnabled = false
    service.reconcileProviderUsage()
    expect(signal?.aborted).toBe(true)
    pendingOpenCode.resolve(reading('opencode-go', 21))
    const afterAbort = await inFlight
    expect(afterAbort.opencodeGo?.status).toBe('unavailable')
    expect(afterAbort.claude?.session?.usedPercent).toBe(36)

    // Re-enabling OpenCode Go while a viewer is active triggers a refresh.
    const releaseViewer = service.addUsageViewer()
    try {
      vi.mocked(fetchOpenCodeGoUsage).mockClear()
      vi.mocked(fetchOpenCodeGoUsage).mockImplementationOnce(async () => reading('opencode-go', 52))
      opencodeEnabled = true
      service.reconcileProviderUsage()
      await vi.waitFor(async () => {
        expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(52)
      })
      expect(fetchOpenCodeGoUsage).toHaveBeenCalledTimes(1)
    } finally {
      releaseViewer()
    }
  } finally {
    service.stop()
  }
})

it('waits five minutes to resend a login after a refresh throws', async () => {
  const service = new RateLimitService()
  const claude = vi.mocked(fetchActiveClaudeRateLimits)
  claude.mockImplementation(async () => claudeFailure('Sign in again'))
  let lookups = 0
  // Fails only on the lookup that follows the provider requests.
  service.setClaudeAuthPreparationResolver(async () => {
    lookups += 1
    if (lookups % 2 === 0) {
      throw new Error('EACCES')
    }
    return { envPatch: {}, provenance: 'system', configDir: '/claude' }
  })

  try {
    await expect(service.refreshIfStale()).rejects.toThrow('EACCES')
    expect(claude).toHaveBeenCalledTimes(1)

    vi.setSystemTime(start + 299_000)
    await service.refreshIfStale()
    expect(claude).toHaveBeenCalledTimes(1)
    await expect(service.refresh()).rejects.toThrow('EACCES')
    expect(claude).toHaveBeenCalledTimes(2)

    vi.setSystemTime(start + 598_000)
    await service.refreshIfStale()
    expect(claude).toHaveBeenCalledTimes(2)
    vi.setSystemTime(start + 599_000)
    await expect(service.refreshIfStale()).rejects.toThrow('EACCES')
    expect(claude).toHaveBeenCalledTimes(3)
  } finally {
    service.stop()
  }
})

it('recovers a focused Claude stale-token failure on backoff and pauses timers while unwatched', async () => {
  const claude = vi.mocked(fetchActiveClaudeRateLimits)
  const opencode = vi.mocked(fetchOpenCodeGoUsage)
  let claudeAttempt = 0
  claude.mockImplementation(async () => {
    claudeAttempt += 1
    return claudeAttempt <= 2
      ? {
          provider: 'claude',
          session: null,
          weekly: null,
          updatedAt: Date.now(),
          error: 'Claude usage updates the next time Claude runs.',
          status: 'error',
          usageMetadata: { failureKind: 'stale-token', source: 'oauth' }
        }
      : reading('claude', 42)
  })
  opencode.mockImplementation(async () => reading('opencode-go', 15))

  const service = new RateLimitService()
  let focused = false
  let visible = false
  const win = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isVisible: () => visible,
    isMinimized: () => false,
    isFocused: () => focused,
    webContents: { send: vi.fn() }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: attach uses only the window methods above.
  service.attach(win as unknown as BrowserWindow)
  service.start({ fetchImmediately: false })

  try {
    // Hidden and unfocused: no startup fetch and no idle poll wakes after 1h.
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect((await service.getState()).claude).toBeNull()

    // Showing before focus bootstraps once; focusing admits one immediate retry, then scheduled backoff (60s for streak 2) recovers Claude alone.
    visible = true
    win.emit('show')
    await vi.waitFor(() => expect(claude).toHaveBeenCalledTimes(1))
    expect((await service.getState()).claude?.status).toBe('error')
    expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(15)
    expect(opencode).toHaveBeenCalledTimes(1)

    focused = true
    win.emit('focus')
    await vi.advanceTimersByTimeAsync(0)
    expect(claude).toHaveBeenCalledTimes(2)
    expect(opencode).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(59_999)
    expect(claude).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1)
    expect(claude).toHaveBeenCalledTimes(3)
    expect(opencode).toHaveBeenCalledTimes(1)
    expect((await service.getState()).claude?.session?.usedPercent).toBe(42)

    // Blurring stops further background polls even across an hour of idle time.
    focused = false
    win.emit('blur')
    opencode.mockImplementation(async () => reading('opencode-go', 99))
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect((await service.getState()).opencodeGo?.session?.usedPercent).toBe(15)
  } finally {
    service.stop()
  }
})
