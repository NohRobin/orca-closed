import { useMemo, useState } from 'react'
import { useZonesHeldWhileEngaged } from '@/components/sidebar/worktree-list/listing/use-order-hold'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  botPreviewSignal,
  type BotPreviewFacts
} from '../../../../shared/bots/bot-collapsed-preview'
import {
  botSidebarZone,
  groupByBotSidebarZone,
  type BotSidebarZone
} from '../../../../shared/bots/bot-sidebar-zones'
import { getBotsZoneGroupKey } from '../../../../shared/sidebar-list/sections/group-keys'
import type { BotSidebarSelectionEntry } from './use-bot-sidebar-selection'
import type { BotRowZone } from './BotZoneRowParts'

type Entry = BotSidebarSelectionEntry
export type BotSidebarZoneItem = {
  kind: 'zone'
  id: string
  zone: BotSidebarZone
  count: number
  unread: boolean
  collapsed: boolean
  first: true
  last: boolean
}
export type BotSidebarEntryItem = {
  kind: 'entry'
  id: string
  entry: Entry
  /** Its place among its area's rows. */
  index: number
  zone: BotRowZone | null
  last: boolean
}
export type BotSidebarItem = BotSidebarZoneItem | BotSidebarEntryItem

/** The list's areas, held still while the pointer or keyboard is in it, and the rows they draw. */
export function useBotSidebarZones(
  entries: readonly Entry[],
  botZones: ReadonlyMap<string, BotSidebarZone>,
  groupFacts: ReadonlyMap<string, BotPreviewFacts>,
  enabled: boolean
) {
  const live = new Map<string, BotSidebarZone>()
  if (enabled) {
    for (const { id, kind } of entries) {
      const facts = kind === 'group' ? groupFacts.get(id) : undefined
      live.set(
        id,
        botZones.get(id) ?? (facts ? botSidebarZone(botPreviewSignal(facts), facts.status) : 'rest')
      )
    }
  }
  const shown = useZonesHeldWhileEngaged(live, 'bots')
  const workingFolded = useAppStoreKey('collapsedGroups', (keys) =>
    keys.has(getBotsZoneGroupKey('working'))
  )
  const restFolded = useAppStoreKey('collapsedGroups', (keys) =>
    keys.has(getBotsZoneGroupKey('rest'))
  )
  const groups = useMemo(
    () => (enabled ? groupByBotSidebarZone(entries, shown) : null),
    [enabled, entries, shown]
  )
  const items: BotSidebarItem[] = []
  const visibleEntries: Entry[] = []
  const foldedZoneById = new Map<string, 'working' | 'rest'>()
  if (!groups) {
    entries.forEach((entry, index) => {
      items.push({ kind: 'entry', id: entry.id, entry, index, zone: null, last: false })
      visibleEntries.push(entry)
    })
  } else {
    for (const { zone, entries: rows } of groups) {
      if (zone === 'rest' && rows.length === 0) {
        continue
      }
      const collapsed =
        rows.length > 0 && (zone === 'working' ? workingFolded : zone === 'rest' && restFolded)
      items.push({
        kind: 'zone',
        id: `zone:${zone}`,
        zone,
        count: rows.length,
        unread: rows.some(({ home }) => home.isUnread),
        collapsed,
        first: true,
        last: collapsed || rows.length === 0
      })
      rows.forEach((entry, index) => {
        if (collapsed && zone !== 'attention') {
          foldedZoneById.set(entry.id, zone)
          return
        }
        visibleEntries.push(entry)
        items.push({
          kind: 'entry',
          id: entry.id,
          entry,
          index,
          zone: { shown: zone, live: live.get(entry.id) ?? zone },
          last: index === rows.length - 1
        })
      })
    }
  }
  // Unfolding an area for a reveal keeps the row mounted until the reveal has scrolled to it.
  const [unfoldedFor, setUnfoldedFor] = useState<string | null>(null)
  const unfoldZoneOf = (id: string): boolean => {
    const zone = foldedZoneById.get(id)
    if (!zone) {
      return false
    }
    setUnfoldedFor(id)
    appStoreActions.toggleCollapsedGroup(getBotsZoneGroupKey(zone))
    return true
  }
  const asking = [...live].filter(([, zone]) => zone === 'attention').map(([id]) => id)
  return {
    items,
    visibleEntries,
    groups,
    unfoldedFor,
    unfoldZoneOf,
    /** How many need the owner now, and whether any of them is still drawn elsewhere. */
    attention: {
      count: asking.length,
      held: asking.some((id) => shown.get(id) !== 'attention')
    },
    /** Changes exactly when a row changes area. */
    layoutKey: [...shown]
      .map(([id, zone]) => `${id}\u0000${zone}`)
      .sort()
      .join('\n')
  }
}
