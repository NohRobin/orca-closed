import { dropOutsideWindow } from '@/lib/workspace/ownership/window-drop'
import {
  claimWindowItem,
  currentWindowKey,
  isMainWindow,
  ownerWindowKeyOfWorkspace,
  releaseWindowItem
} from '@/lib/workspace/ownership/window-ownership-client'
import {
  MAIN_WINDOW_KEY,
  type BotWindowClaim
} from '../../../../shared/window-ownership/window-claims'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { useCallback, useMemo, useRef } from 'react'
import type React from 'react'
import { toast } from 'sonner'
import { useFloatingProjectGroupHeaderDrag } from '@/components/sidebar/worktree-list/drag/use-floating-project-group-header-drag'
import {
  ROOT_PROJECT_GROUP_HEADER_BUCKET,
  type ProjectGroupHeaderDragItem
} from '@/components/sidebar/worktree-list/drag/project-group-header-drop'
import { updateBot } from '@/lib/bot-catalog'
import { readBotHostState } from '@/lib/bot-catalog-snapshot'
import { callBotRpc } from '@/lib/bot-hosts'
import { botErrorMessage } from './bot-presentation'
import type { BotSidebarSelectionEntry } from './use-bot-sidebar-selection'
import {
  botSidebarOrdersAfterZoneDrop,
  type BotSidebarZone,
  type BotSidebarZoneGroup
} from '../../../../shared/bots/bot-sidebar-zones'

const zoneParentId = (zone: BotSidebarZone): string => `zone:${zone}`

/** The drag bucket of one area's rows; without areas the whole list is one bucket. */
export function botSidebarDragBucket(zone: BotSidebarZone | null): string {
  return zone ? `parent:${zoneParentId(zone)}` : ROOT_PROJECT_GROUP_HEADER_BUCKET
}

const orderOf = (entry: BotSidebarSelectionEntry): number | undefined =>
  (entry.kind === 'bot' ? entry.bot : entry.group).sidebarOrder

/** Drag-reorder controller for the Bots sidebar. Each area is a bucket of its own, so a drop past
 *  its edge lands at that edge: dragging never changes what a bot is doing. */
export function useBotSidebarReorder(
  entries: readonly BotSidebarSelectionEntry[],
  groups: readonly BotSidebarZoneGroup<BotSidebarSelectionEntry>[] | null,
  listRef: React.RefObject<HTMLDivElement | null>,
  canReorder: boolean
) {
  const botIdsByBucket = useMemo(
    () =>
      new Map(
        groups
          ? groups.map((group) => [
              botSidebarDragBucket(group.zone),
              group.entries.map(({ id }) => id)
            ])
          : [[botSidebarDragBucket(null), entries.map(({ id }) => id)]]
      ),
    [entries, groups]
  )
  const dragItemById = useMemo(() => {
    // -1 matches no place, so a drop reports its whole bucket and `commitOrder` can weigh it whole.
    const item = (parentGroupId: string | null): ProjectGroupHeaderDragItem => ({
      parentGroupId,
      tabOrder: -1
    })
    const items = new Map(entries.map((entry) => [entry.id, item(null)]))
    for (const group of groups ?? []) {
      items.set(zoneParentId(group.zone), item(null))
      group.entries.forEach(({ id }) => items.set(id, item(zoneParentId(group.zone))))
    }
    return items
  }, [entries, groups])
  const saveOrder = useCallback(
    (id: string, sidebarOrder: number) => {
      const entry = entries.find((candidate) => candidate.id === id)
      // A disconnected server's rows keep their place; a first drop doesn't write to them.
      if (
        !entry ||
        readBotHostState((entry.kind === 'bot' ? entry.bot : entry.group).hostId) !== 'live'
      ) {
        return
      }
      const saved =
        entry.kind === 'group'
          ? callBotRpc(entry.group, 'bots.groups.reorder', {
              groupId: entry.group.id,
              sidebarOrder
            })
          : updateBot(entry.bot, { sidebarOrder })
      saved.catch((error: unknown) => toast.error(botErrorMessage(error)))
    },
    [entries]
  )
  const dropped = useRef<string[]>([])
  const commitOrder = useCallback(
    (id: string, index: number) => {
      const order = index === 0 ? [] : dropped.current
      order.push(id)
      dropped.current = order
      const bucket = [...botIdsByBucket.values()].find((ids) => ids.includes(id))
      if (order.length !== bucket?.length) {
        return
      }
      dropped.current = []
      const saved = entries.map((entry) => ({ id: entry.id, sidebarOrder: orderOf(entry) }))
      for (const next of botSidebarOrdersAfterZoneDrop(saved, order)) {
        saveOrder(next.id, next.sidebarOrder)
      }
    },
    [botIdsByBucket, entries, saveOrder]
  )
  const drag = useFloatingProjectGroupHeaderDrag({
    sidebarProjectGroupHeaderIdsByBucket: botIdsByBucket,
    projectGroupById: dragItemById,
    onCommitProjectGroupTabOrder: canReorder ? commitOrder : () => {},
    onWindowDrop: window.api?.ownership?.dropTarget
      ? (event, id) =>
          dropOutsideWindow(event, (target, dropPoint) => {
            const entry = entries.find((candidate) => candidate.id === id)
            if (entry?.kind !== 'bot' || readBotHostState(entry.bot.hostId) !== 'live') {
              return
            }
            const { bot, home } = entry
            const claim: BotWindowClaim = {
              kind: 'bot',
              hostId: bot.hostId,
              homeWorkspaceKey: folderWorkspaceKey(home.id),
              botId: bot.id
            }
            if (
              ownerWindowKeyOfWorkspace(claim.homeWorkspaceKey, claim.hostId) !== currentWindowKey()
            ) {
              return
            }
            if (target === null && isMainWindow()) {
              return claimWindowItem(claim, 'new-window', { dropPoint })
            }
            if (target === MAIN_WINDOW_KEY && !isMainWindow()) {
              return releaseWindowItem(currentWindowKey(), claim)
            }
            return undefined
          })
      : undefined,
    clampToBucket: groups !== null,
    getScrollContainer: () => listRef.current
  })
  return { ...drag, offsets: canReorder ? drag.state.previewOffsetsById : undefined }
}
