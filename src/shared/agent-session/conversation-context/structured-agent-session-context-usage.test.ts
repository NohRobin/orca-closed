import { expect, it } from 'vitest'
import { selectStructuredAgentContextUsage } from './structured-agent-session-context-usage'

const used = {
  kind: 'estimate' as const,
  usage: {
    inputTokens: 7_000,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 1_000,
    outputTokens: 0
  },
  capturedAt: 1
}

it('states no share of an unconfirmed window', () => {
  expect(selectStructuredAgentContextUsage([], undefined, 0, { used })).toMatchObject({
    usedTokens: 8_000,
    windowTokens: null,
    percentage: null
  })
  expect(
    selectStructuredAgentContextUsage([], undefined, 0, {
      used,
      window: { tokens: 32_000, capturedAt: 1 }
    })
  ).toMatchObject({ usedTokens: 8_000, windowTokens: 32_000, percentage: 25 })
})
