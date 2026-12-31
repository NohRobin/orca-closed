import type React from 'react'
import { lazyWithPreload } from '@/app-shell/startup/lazy-with-retry'
import { appStoreActions } from '@/store/actions'
import type { Bot } from '../../../../shared/bot-types'
import { getBotsZoneGroupKey } from '../../../../shared/sidebar-list/sections/group-keys'
import { BotSidebarDragFrame, type BotSidebarEntryDrag } from './BotSidebarDragFrame'
import { BotSidebarVirtualRows } from './BotSidebarVirtualRows'
import { BotSidebarZoneMotion } from './BotSidebarZoneMotion'
import { BotSidebarZoneHeader, BotSidebarZoneSlice } from './BotSidebarZones'
import type { BotRowZone } from './BotZoneRowParts'
import { botSidebarDragBucket, type useBotSidebarReorder } from './use-bot-sidebar-reorder'
import type { BotSidebarRowSelection, BotSidebarSelectionEntry } from './use-bot-sidebar-selection'
import type { BotSidebarZoneItem, useBotSidebarZones } from './use-bot-sidebar-zones'

const BotEntry = lazyWithPreload(
  () => import('./BotSidebarEntry').then((module) => ({ default: module.BotSidebarEntry })),
  { reloadKey: 'bot-sidebar-entry' }
)
export type BotEntryProps = React.ComponentProps<typeof BotEntry>

type SharedRowProps = {
  onOpen: () => void
  beginRename: boolean
  onBeginRenameConsumed: () => void
  selection: BotSidebarRowSelection
  zone: BotRowZone | null
}

/** The Bots list's rows, under their areas' headers where it has areas. */
export function BotSidebarListRows({
  zones,
  drag,
  draggable,
  windowDrag,
  listRef,
  revealId,
  previewId,
  recoveryEnabled,
  refFor,
  renamingId,
  onRenameConsumed,
  selectionForEntry,
  onOpen,
  renderGroup,
  isActiveHome,
  botRowProps,
  Entry: EagerEntry
}: {
  zones: ReturnType<typeof useBotSidebarZones>
  drag: ReturnType<typeof useBotSidebarReorder>
  draggable: boolean
  windowDrag: boolean
  listRef: React.RefObject<HTMLDivElement | null>
  revealId: string | undefined
  previewId: string | undefined
  recoveryEnabled: boolean
  refFor: ((id: string) => React.RefCallback<HTMLDivElement> | undefined) | undefined
  renamingId: string | null
  onRenameConsumed: (id: string) => void
  selectionForEntry: (entry: BotSidebarSelectionEntry) => BotSidebarRowSelection
  onOpen: () => void
  renderGroup: (
    entry: Extract<BotSidebarSelectionEntry, { kind: 'group' }>,
    row: SharedRowProps
  ) => React.ReactNode
  isActiveHome: (bot: Bot, homeId: string) => boolean
  botRowProps: Pick<
    BotEntryProps,
    'alwaysExpanded' | 'ignoreSleepingWorkers' | 'onShortcutWorkersChange'
  >
  Entry: React.ComponentType<BotEntryProps> | undefined
}): React.JSX.Element {
  return (
    <BotSidebarZoneMotion layoutKey={zones.layoutKey} listRef={listRef}>
      <BotSidebarVirtualRows
        getPendingEntry={recoveryEnabled ? BotEntry.WithFallback.getPending : undefined}
        entries={zones.items}
        onMissing={zones.unfoldZoneOf}
        draggingId={drag.state.draggingGroupId}
        revealId={revealId}
        previewId={previewId}
        renderEntry={(item, _index, fallback, previewRef) => {
          if (item.kind === 'zone') {
            return <ZoneHeaderItem item={item} />
          }
          const { entry, index, zone } = item
          const inZone = (row: React.ReactNode): React.ReactNode =>
            zone ? (
              <BotSidebarZoneSlice zone={zone.shown} first={false} last={item.last}>
                {row}
              </BotSidebarZoneSlice>
            ) : (
              row
            )
          const rowRef = refFor?.(entry.id) ?? previewRef
          const entryDrag: BotSidebarEntryDrag | undefined =
            draggable || (windowDrag && entry.kind === 'bot')
              ? {
                  index,
                  bucket: botSidebarDragBucket(zone?.shown ?? null),
                  dragging: drag.state.draggingGroupId === entry.id,
                  settling: drag.state.draggingGroupId !== null,
                  offset: drag.offsets?.get(entry.id) ?? 0,
                  onPointerDown: (event) => drag.onHandlePointerDown(event, entry.id)
                }
              : undefined
          const row: SharedRowProps = {
            onOpen,
            beginRename: renamingId === entry.id,
            onBeginRenameConsumed: () => onRenameConsumed(entry.id),
            selection: selectionForEntry(entry),
            zone
          }
          if (entry.kind === 'group') {
            return inZone(
              <BotSidebarDragFrame id={entry.id} drag={entryDrag} rowRef={rowRef}>
                {renderGroup(entry, row)}
              </BotSidebarDragFrame>
            )
          }
          const props = {
            ...row,
            ...botRowProps,
            bot: entry.bot,
            home: entry.home,
            rowRef,
            isActive: isActiveHome(entry.bot, entry.home.id),
            drag: entryDrag
          }
          if (EagerEntry) {
            return inZone(<EagerEntry {...props} />)
          }
          if (!recoveryEnabled && !BotEntry.isLoaded()) {
            return inZone(fallback)
          }
          return inZone(
            <BotEntry.WithFallback
              fallback={fallback}
              recoveryEnabled={recoveryEnabled}
              {...props}
            />
          )
        }}
      />
    </BotSidebarZoneMotion>
  )
}

function ZoneHeaderItem({
  item: { zone, count, unread, collapsed, last }
}: {
  item: BotSidebarZoneItem
}): React.JSX.Element {
  return (
    <BotSidebarZoneSlice zone={zone} empty={count === 0} first last={last}>
      <BotSidebarZoneHeader
        zone={zone}
        count={count}
        unread={unread}
        collapsed={collapsed}
        onToggle={
          zone === 'attention'
            ? null
            : () => appStoreActions.toggleCollapsedGroup(getBotsZoneGroupKey(zone))
        }
      />
    </BotSidebarZoneSlice>
  )
}
