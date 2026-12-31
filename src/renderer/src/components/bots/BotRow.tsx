import React, { useEffect } from 'react'
import { Server } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { openBotWorkspace, updateBot } from '@/lib/bot-catalog'
import {
  focusWindowByKey,
  routeWorkspaceSelectionToOwner
} from '@/lib/workspace/ownership/window-ownership-client'
import { WindowMarkerBadge } from '@/components/window-ownership/WindowMarkerBadge'
import {
  endSharedBotPendingOpen,
  rememberSharedBotOpen,
  useSharedBotPendingOpen
} from '@/lib/shared-bot-pending-open'
import { endTeammateView } from '@/runtime/teammate-view/teammate-view-owner'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import {
  homeOfPersonWorkspace,
  isPersonWorkspaceKey
} from '../../../../shared/workspace/identity/person-workspace-key'
import { useAppStore } from '@/store'
import { toast } from 'sonner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useBotUpNextUnseen } from '@/lib/bot-up-next-unseen'
import { cn } from '@/lib/class-names'
import type { Bot } from '../../../../shared/bot-types'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import { botErrorMessage } from './bot-presentation'
import { BotAvatar } from './BotAvatar'
import { botRowLineAge, BotRowLineView } from './BotRowActivityLine'
import { BotRowMenuFooter, BotRowMenuItems, BotRowWindowMenuItems } from './BotRowContextMenu'
import { BotRowZoneEnd, useKeptWhile, type BotRowZone } from './BotZoneRowParts'
import { BotRowFoldToggle, type BotRowFold } from './BotRowFoldToggle'
import { BotSidebarRow, type BotSidebarRowSelection } from './BotSidebarRow'
import { revealBotHome } from './BotHoverNeedsYou'
import { BotHoverDetails, useBotRowDetails } from './BotHoverDetails'
import { usageLimitStopBadgeTip } from './BotUsageLimitMark'
import { BotUpNextCount } from './BotUpNextCount'
import { revealBotUpNext } from './bot-up-next-reveal'
import { setBotPurpose } from './bot-purpose-cache'
import { botSidebarEntryKey } from './bot-sidebar-entry-keys'
import { BotShareMark, useBotShareLine } from './sharing/BotShareMark'
import { useSharedBotHostOf } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { BotTeamShareDialogHost } from './team-share/BotTeamShareDialogHost'
import { useBotPanelSharing } from './team-share/use-bot-panel-sharing'

type BotRowProps = {
  bot: Bot
  home: FolderWorkspace
  isActive: boolean
  onOpen: () => void
  /** The fold toggle for a bot with workspaces. */
  fold?: BotRowFold | null
  /** Set when another window owns this bot's home; renders as a quiet marker row with zero host reads. */
  windowMarkerKey?: string | null
  /** The Bots section's reorder: this row is where a drag starts. */
  dragHandle?: boolean
  beginRename?: boolean
  onBeginRenameConsumed?: () => void
  selection?: BotSidebarRowSelection
  /** Set where the list is split into areas. */
  zone?: BotRowZone | null
}

export function BotRow({
  bot,
  home,
  isActive,
  onOpen,
  fold = null,
  windowMarkerKey = null,
  dragHandle = false,
  beginRename = false,
  onBeginRenameConsumed,
  selection,
  zone = null
}: BotRowProps): React.JSX.Element {
  const isMarker = Boolean(windowMarkerKey)
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const details = useBotRowDetails(bot, home, { skipHostReads: isMarker })
  const { workspaceId, status, hostLabel, down, offline, description, limit, now } = details
  const isUnread = home.isUnread && !offline
  const upNextNew = useBotUpNextUnseen(isMarker ? null : bot)
  const held = zone !== null && zone.shown !== zone.live && zone.shown !== 'working'
  const { line, working } = useKeptWhile(
    { line: details.line, working: offline ? 0 : (fold?.counts.working ?? 0) },
    held
  )
  const workers =
    zone && zone.shown !== 'rest' && working > 0 && line?.kind !== 'workingElsewhere' ? working : 0
  const age = isMarker || offline ? null : botRowLineAge(line, now, intlLocale)
  const shareLine = useBotShareLine(bot)
  const pendingOpen = useSharedBotPendingOpen()
  const opening = !isMarker && pendingOpen?.hostId === bot.hostId && pendingOpen.botId === bot.id
  // A teammate's agent: its owner's computer runs it, named by the share mark, and only the owner manages it.
  const shared = useSharedBotHostOf(bot.hostId) !== null
  const hostPill = hostLabel && !shared ? <BotRowHostIcon label={hostLabel} /> : null
  // The Bots search matches purposes from what each listed row shows; it never reads SOUL.md.
  const purposeKey = botSidebarEntryKey(bot)
  useEffect(() => {
    if (!isMarker) {
      setBotPurpose(purposeKey, description)
    }
  }, [isMarker, purposeKey, description])
  useEffect(() => () => setBotPurpose(purposeKey, null), [purposeKey])

  // Opening never unfolds; only the chevron folds. A double-click's second click renames, a held key repeats.
  const open = (event: { detail: number; repeat?: boolean }): void => {
    if (event.detail > 1 || event.repeat) {
      return
    }
    if (windowMarkerKey) {
      void focusWindowByKey(windowMarkerKey).catch((error: unknown) => {
        console.warn('[ownership] Focus bot window failed:', error)
      })
      return
    }
    openBotFromSidebar(bot, onOpen)
  }
  const { sharing, setSharing, sharingOffered } = useBotPanelSharing()
  return (
    <>
      <BotSidebarRow
        avatar={
          <BotAvatar
            bot={bot}
            className={cn(
              'rounded-md',
              zone?.shown === 'rest' ? 'size-6.5 text-xs' : 'size-8 text-sm'
            )}
          />
        }
        name={bot.name}
        nameMark={shareLine ? <BotShareMark line={shareLine} /> : null}
        windowBadge={
          isMarker && windowMarkerKey ? (
            <WindowMarkerBadge windowKey={windowMarkerKey} variant="icon" />
          ) : null
        }
        windowMarkerKey={windowMarkerKey}
        workspaceId={workspaceId}
        hostId={bot.hostId}
        status={offline ? null : status}
        // The badge alone says it: its tip names the limit and when it resumes.
        stopTip={
          !isMarker && !offline && limit
            ? usageLimitStopBadgeTip(t, limit.stop, now, intlLocale)
            : null
        }
        isUnread={isUnread}
        isActive={isMarker ? false : isActive || opening}
        expanded={fold ? !fold.folded : undefined}
        dimmed={bot.paused || offline}
        actionsDisabled={offline || shared}
        dragHandle={dragHandle}
        beginRename={beginRename}
        onBeginRenameConsumed={onBeginRenameConsumed}
        onOpen={open}
        onRename={async (name) => {
          try {
            await updateBot(bot, { name })
          } catch (error) {
            throw new Error(botErrorMessage(error))
          }
        }}
        age={age}
        zone={zone?.shown}
        end={
          zone && !offline ? (
            <BotRowZoneEnd
              zone={zone}
              workingSince={details.workingSince}
              // A quiet bot with nothing to quote still says when it was last active.
              at={
                line?.kind === 'activity'
                  ? line.at
                  : line === null && zone.shown === 'rest'
                    ? home.lastActivityAt || null
                    : null
              }
              unread={isUnread}
              now={now}
            />
          ) : null
        }
        // Time by the name, Up next count under it; both end where the fold strip starts.
        line={
          isMarker ? null : line ||
            (zone?.shown !== 'rest' && (description || fold)) ||
            upNextNew > 0 ||
            hostPill ||
            offline ? (
            <BotRowLineView
              line={line}
              fallback={zone ? null : description}
              asking={zone?.shown === 'attention'}
              unread={isUnread}
              now={now}
              down={down}
              leading={hostPill}
              trailing={
                <>
                  {workers > 0 && zone?.shown === 'working' ? (
                    <span className="shrink-0 text-2xs">
                      {t('bots.zones.workers', '{{count}} workers', {
                        count: workers,
                        defaultValue_one: '{{count}} worker'
                      })}
                    </span>
                  ) : null}
                  {upNextNew > 0 && !offline ? (
                    <BotUpNextCount
                      count={upNextNew}
                      onReveal={() => {
                        openBotFromSidebar(bot, () => {
                          onOpen()
                          revealBotUpNext(bot.id)
                        })
                      }}
                    />
                  ) : null}
                </>
              }
            />
          ) : null
        }
        footnote={
          workers > 0 && zone?.shown === 'attention'
            ? t('bots.zones.workersRunning', '{{count}} workers running', {
                count: workers,
                defaultValue_one: '{{count}} worker running'
              })
            : null
        }
        trailing={
          fold ? (
            <BotRowFoldToggle
              botName={bot.name}
              fold={fold}
              zoned={zone !== null}
              working={!offline && status === 'working'}
            />
          ) : null
        }
        hoverDetails={(keyboardFocus) => (
          <BotHoverDetails
            bot={bot}
            details={details}
            windowKey={windowMarkerKey}
            showHostOnFocus={keyboardFocus}
            onOpenHome={() => {
              if (windowMarkerKey) {
                void focusWindowByKey(windowMarkerKey).catch((error: unknown) => {
                  console.warn('[ownership] Focus bot window failed:', error)
                })
                return
              }
              openBotHomePanelFromSidebar(bot, onOpen)
            }}
          />
        )}
        menuHeader={
          <BotRowWindowMenuItems
            bot={bot}
            home={home}
            windowKey={windowMarkerKey}
            offline={offline}
          />
        }
        menuItems={
          shared ? null : (
            <BotRowMenuItems
              bot={bot}
              home={home}
              offline={offline}
              onShare={sharingOffered ? () => setSharing('people') : undefined}
            />
          )
        }
        menuFooter={shared ? null : <BotRowMenuFooter bot={bot} offline={offline} />}
        selection={selection}
      />
      {sharing === 'people' ? (
        <BotTeamShareDialogHost bot={bot} onClose={() => setSharing(null)} />
      ) : null}
    </>
  )
}

// Each row open; a fallback Home open still in flight yields to any later sidebar open.
let rowOpenClick = 0

function startSidebarBotOpen(bot: Bot, onOpened: () => void, current?: () => boolean): void {
  void openBotWorkspace(bot, current ? { current } : undefined)
    .then((opened) => {
      if (opened) {
        onOpened()
      }
    })
    .catch((error: unknown) => {
      toast.error(botErrorMessage(error))
    })
}

/** Opens the bot's workspace on its last active tab (falling back to Home if none); `onOpened` runs once opened. */
export function openBotFromSidebar(bot: Bot, onOpened: () => void): boolean {
  endSharedBotPendingOpen()
  rowOpenClick += 1
  const home = folderWorkspaceKey(bot.folderWorkspaceId)
  if (routeWorkspaceSelectionToOwner(home, bot.hostId)) {
    return false
  }
  const active = useAppStore.getState().activeWorktreeId
  // Clicking the agent's row while viewing a teammate's workspace leaves the view (settling unsaved edits first).
  if (active && isPersonWorkspaceKey(active) && homeOfPersonWorkspace(active) === home) {
    const click = rowOpenClick
    endTeammateView(home, 'agent-row', () => {
      startSidebarBotOpen(bot, onOpened, () => click === rowOpenClick)
    })
    return true
  }
  // A shared agent its host hasn't listed has no home to open yet: it opens once listed.
  if (rememberSharedBotOpen(bot, (listed, current) => openBotWorkspace(listed, { current }))) {
    onOpened()
    return true
  }
  const click = rowOpenClick
  startSidebarBotOpen(bot, onOpened, () => click === rowOpenClick)
  return true
}

export function openBotHomePanelFromSidebar(bot: Bot, onOpened: () => void): void {
  openBotFromSidebar(bot, () => {
    onOpened()
    revealBotHome()
  })
}

/** A paired server's bot: a glyph on its second line, the server's name in its tooltip, so the
 *  line keeps its width for what the bot is doing. */
function BotRowHostIcon({ label }: { label: string }): React.JSX.Element {
  const t = useTranslate()
  const tip = t('bots.row.runsOn', 'Runs on {{host}}', { host: label })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={tip} className="flex shrink-0 items-center">
          <Server className="size-3" aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{tip}</TooltipContent>
    </Tooltip>
  )
}
