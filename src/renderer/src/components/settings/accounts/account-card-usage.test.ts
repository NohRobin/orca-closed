import { describe, expect, it } from 'vitest'

import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getNextAccountUsageResetAt } from './account-card-usage'

import { isSameRateLimitTarget } from './use-accounts-pane-roster'

const NOW = Date.UTC(2026, 11, 6, 12, 0, 0)
const HOUR = 60 * 60 * 1000

function reading(overrides: Partial<ProviderRateLimits> = {}): ProviderRateLimits {
  return {
    provider: 'claude',
    session: {
      usedPercent: 23,
      windowMinutes: 300,
      resetsAt: NOW + 2 * HOUR,
      resetDescription: null
    },
    weekly: {
      usedPercent: 18,
      windowMinutes: 10080,
      resetsAt: NOW + 48 * HOUR,
      resetDescription: null
    },
    updatedAt: NOW - 60_000,
    error: null,
    status: 'ok',
    ...overrides
  }
}

describe('getNextAccountUsageResetAt', () => {
  it('returns the earliest future reset time across nonzero usage windows', () => {
    expect(getNextAccountUsageResetAt(null, NOW)).toBeNull()
    expect(
      getNextAccountUsageResetAt(
        reading({
          session: {
            usedPercent: 0,
            windowMinutes: 300,
            resetsAt: NOW + 10_000,
            resetDescription: null
          },
          weekly: {
            usedPercent: 0.4,
            windowMinutes: 10080,
            resetsAt: NOW + 60_000,
            resetDescription: null
          }
        }),
        NOW
      )
    ).toBe(NOW + 60_000)
    expect(
      getNextAccountUsageResetAt(
        reading({
          session: {
            usedPercent: 12,
            windowMinutes: 300,
            resetsAt: NOW + 30_000,
            resetDescription: null
          },
          weekly: {
            usedPercent: 40,
            windowMinutes: 10080,
            resetsAt: NOW + 10_000,
            resetDescription: null
          }
        }),
        NOW
      )
    ).toBe(NOW + 10_000)
    expect(
      getNextAccountUsageResetAt(
        reading({
          session: {
            usedPercent: 12,
            windowMinutes: 300,
            resetsAt: NOW - 1000,
            resetDescription: null
          },
          weekly: {
            usedPercent: 0,
            windowMinutes: 10080,
            resetsAt: NOW + 10_000,
            resetDescription: null
          }
        }),
        NOW
      )
    ).toBeNull()
  })
})

describe('mergeRemoteProviderUsage', () => {})

describe('isSameRateLimitTarget and applyLocalTargetReading', () => {
  it('matches targets case-insensitively and separates host from WSL', () => {
    expect(
      isSameRateLimitTarget(
        { runtime: 'host', wslDistro: null },
        { runtime: 'host', wslDistro: null }
      )
    ).toBe(true)
    expect(
      isSameRateLimitTarget(
        { runtime: 'wsl', wslDistro: 'Ubuntu' },
        { runtime: 'wsl', wslDistro: 'ubuntu' }
      )
    ).toBe(true)
    expect(
      isSameRateLimitTarget(
        { runtime: 'host', wslDistro: null },
        { runtime: 'wsl', wslDistro: 'Ubuntu' }
      )
    ).toBe(false)
    expect(
      isSameRateLimitTarget(
        { runtime: 'wsl', wslDistro: 'Ubuntu' },
        { runtime: 'wsl', wslDistro: 'Debian' }
      )
    ).toBe(false)
  })
})
