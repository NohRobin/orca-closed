import { expect, it } from 'vitest'
import type { AgentStatusEntry } from '../agent-status/contracts/agent-status-types'
import {
  botSidebarOrdersAfterZoneDrop,
  botSidebarZone,
  earliestWorkingStart
} from './bot-sidebar-zones'

it('puts each bot in one area: asks first, then live work, and a down host’s bot with the rest', () => {
  expect(botSidebarZone('attention', 'working')).toBe('attention')
  expect(botSidebarZone('unread', 'working')).toBe('working')
  expect(botSidebarZone('working', 'monitoring')).toBe('working')
  expect(botSidebarZone('unread', 'active')).toBe('rest')
  expect(botSidebarZone('attention', 'working', true)).toBe('rest')
})

it('saves a drop inside one area without moving the other areas’ bots', () => {
  const saved = ['ask', 'work-1', 'quiet', 'work-2', 'work-3'].map((id, sidebarOrder) => ({
    id,
    sidebarOrder
  }))
  // work-3 dropped first among the working bots, which hold places 1, 3 and 4.
  expect(botSidebarOrdersAfterZoneDrop(saved, ['work-3', 'work-1', 'work-2'])).toEqual([
    { id: 'work-3', sidebarOrder: 1 },
    { id: 'work-1', sidebarOrder: 3 },
    { id: 'work-2', sidebarOrder: 4 }
  ])
})

it('places every bot once a drop happens in a list never ordered before', () => {
  const saved = ['a', 'b', 'c'].map((id) => ({ id, sidebarOrder: undefined }))
  expect(botSidebarOrdersAfterZoneDrop(saved, ['c', 'a'])).toEqual([
    { id: 'c', sidebarOrder: 0 },
    { id: 'b', sidebarOrder: 1 },
    { id: 'a', sidebarOrder: 2 }
  ])
})

it('counts working time from the earliest turn still running', () => {
  const now = 100_000_000
  const entry = (over: Partial<AgentStatusEntry>): AgentStatusEntry =>
    ({ state: 'working', updatedAt: now, stateStartedAt: now, ...over }) as AgentStatusEntry
  expect(
    earliestWorkingStart(
      [
        entry({ stateStartedAt: now - 1000, turnStartedAt: now - 60_000 }),
        entry({ stateStartedAt: now - 30_000 }),
        entry({ state: 'done', stateStartedAt: now - 900_000 }),
        // Gone silent for a day: no longer live.
        entry({ stateStartedAt: now - 90_000_000, updatedAt: now - 86_400_000 })
      ],
      now
    )
  ).toBe(now - 60_000)
  expect(earliestWorkingStart([entry({ state: 'waiting' })], now)).toBeNull()
})
