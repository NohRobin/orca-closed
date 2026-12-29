import { describe, expect, it } from 'vitest'
import { claudeContextWindowFromResult } from './claude-context-usage'

const windowOf = (
  modelUsage: Record<string, { contextWindow: number; canonicalModel?: string }>,
  initModel: string | null,
  responseModel: string | null
) => claudeContextWindowFromResult({ modelUsage }, { initModel, responseModel })

describe('claudeContextWindowFromResult', () => {
  const mixed = {
    'company-main': { contextWindow: 32_000 },
    'company-helper': { contextWindow: 128_000 }
  }

  it('leaves the window unknown when no model of a mixed result is the main one', () => {
    expect(windowOf(mixed, 'router-alias', 'served-name')).toBeNull()
    expect(windowOf(mixed, null, null)).toBeNull()
  })

  it('finds the main model by the requested alias when the gateway answers under another name', () => {
    expect(windowOf(mixed, 'company-main', 'Qwen/served-name')).toBe(32_000)
  })

  it('prefers the model that answered over the one init named', () => {
    expect(windowOf(mixed, 'company-helper', 'company-main')).toBe(32_000)
  })

  it('needs no name when every model has the same window', () => {
    expect(windowOf({ only: { contextWindow: 64_000 } }, 'router-alias', 'served')).toBe(64_000)
  })

  it('keeps the exact 1M variant apart from its base model', () => {
    const variants = {
      'claude-x': { contextWindow: 200_000 },
      'claude-x[1m]': { contextWindow: 1_000_000 }
    }
    expect(windowOf(variants, 'claude-x', 'claude-x')).toBe(200_000)
    expect(windowOf(variants, 'claude-x[1m]', 'claude-x')).toBe(1_000_000)
  })
})
