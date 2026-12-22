import { describe, expect, it } from 'vitest'
import type {
  ProviderRateLimits,
  RateLimitWindow
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getTightestUsageResetAt, getTightestUsageSection } from './usage-headline-sections'

const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

function win(usedPercent: number, resetsAt: number | null, windowMinutes = 300): RateLimitWindow {
  return {
    usedPercent,
    windowMinutes,
    resetsAt,
    resetDescription: null
  }
}

describe('getTightestUsageResetAt', () => {
  it('returns the tightest primary window reset when under 100%', () => {
    const limits: ProviderRateLimits = {
      provider: 'claude',
      session: win(64, NOW + 2 * HOUR, 300),
      weekly: win(38, NOW + 4 * DAY, 10_080),
      updatedAt: NOW,
      error: null,
      status: 'ok'
    }
    const headline = getTightestUsageSection(limits)
    expect(headline).not.toBeNull()
    expect(getTightestUsageResetAt(limits, headline!)).toBe(NOW + 2 * HOUR)
  })
})
