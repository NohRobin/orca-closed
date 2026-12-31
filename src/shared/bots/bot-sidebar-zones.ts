// The Bots list's three areas: what waits on the owner, what is working, and the rest.
import type { AgentStatusEntry } from '../agent-status/contracts/agent-status-types'
import { isAgentStatusFresh } from '../agent-status/contracts/agent-status-freshness'
import type { WorktreeStatus } from '../worktree/row-display/worktree-status-rollup'
import type { BotPreviewSignal } from './bot-collapsed-preview'

export const BOT_SIDEBAR_ZONES = ['attention', 'working', 'rest'] as const
export type BotSidebarZone = (typeof BOT_SIDEBAR_ZONES)[number]

/** Needs you wins over working; an unread result alone stays with the rest. */
export function botSidebarZone(
  signal: BotPreviewSignal,
  status: WorktreeStatus,
  hostDown = false
): BotSidebarZone {
  if (hostDown) {
    return 'rest'
  }
  if (signal === 'attention') {
    return 'attention'
  }
  return status === 'working' || status === 'monitoring' ? 'working' : 'rest'
}

export type BotSidebarZoneGroup<Entry> = { zone: BotSidebarZone; entries: Entry[] }

/** Splits the sorted list by area, keeping the sort inside each. */
export function groupByBotSidebarZone<Entry extends { id: string }>(
  entries: readonly Entry[],
  zoneById: ReadonlyMap<string, BotSidebarZone>
): BotSidebarZoneGroup<Entry>[] {
  return BOT_SIDEBAR_ZONES.map((zone) => ({
    zone,
    entries: entries.filter(({ id }) => (zoneById.get(id) ?? 'rest') === zone)
  }))
}

/**
 * The saved orders to write after a drop inside one area. Its rows trade only the places they
 * already held in the whole list, so rows of the other areas keep theirs.
 */
export function botSidebarOrdersAfterZoneDrop(
  savedOrder: readonly { id: string; sidebarOrder: number | undefined }[],
  zoneOrder: readonly string[]
): { id: string; sidebarOrder: number }[] {
  const moved = new Set(zoneOrder)
  let next = 0
  return savedOrder.flatMap((entry, index) => {
    const id = moved.has(entry.id) ? zoneOrder[next++]! : entry.id
    const saved = savedOrder.find((candidate) => candidate.id === id)?.sidebarOrder
    return saved === index ? [] : [{ id, sidebarOrder: index }]
  })
}

/** When the longest-running of these agents' current turns began, or null when none is working. */
export function earliestWorkingStart(
  entries: readonly AgentStatusEntry[],
  now: number
): number | null {
  let earliest: number | null = null
  for (const entry of entries) {
    if (entry.state !== 'working' || !isAgentStatusFresh(entry, now)) {
      continue
    }
    const start = entry.turnStartedAt ?? entry.stateStartedAt
    earliest = earliest === null ? start : Math.min(earliest, start)
  }
  return earliest
}
