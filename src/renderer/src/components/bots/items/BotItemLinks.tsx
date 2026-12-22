// An item's links, one row layout for all: workers as the Chats tab draws them, then PRs and issues with
// live state, other links, files. Every link opens on click or Enter: web links and files both use the
// link setting's popover or direct open, with files confined to the bot's folder.
import { FileText, GitPullRequest, Hourglass, Link2 } from 'lucide-react'
import { useMemo, useState, type Ref } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { HoverScrollText } from '@/components/hover-scroll-text'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

import type { Bot } from '../../../../../shared/bot-types'
import type { BotItemLinkView } from '../../../../../shared/bots/bot-items'
import { ActivityRowButton } from '../ActivityRowButton'
import { BotAppBrandLogo } from '../apps/BotAppBrandLogo'
import { BotChatTreeWorkerRow } from '../BotChatTreeWorkerRow'
import { useBotGroupFileContexts } from '../BotGroupTranscriptOwner'
import {
  BOT_ITEM_LINK_ROWS,
  botItemLinkPage,
  botItemWorkerRow,
  type BotItemLinkRow
} from '../../../../../shared/bots/bot-item-link-rows'
import type { RoutableBotHome } from '@/lib/workspace/ownership/route-bot-open'
import { createBotItemOwnerRoute, type BotItemFileContext } from './bot-item-file-open'
import { useBotItemLinkOpened, useOpenBotItemFile, useOpenWeb } from './bot-item-link-opened'

import { itemAutomationLabel, useItemAutomation } from './ItemAutomationChip'

const noFolders: never[] = []

/** One line per link; what a second line would say (domain, folder, repo, state) is on hover. */
function LinkRow({
  tip,
  viewportRef,
  ...row
}: React.ComponentProps<typeof ActivityRowButton> & {
  tip?: string
  viewportRef?: Ref<HTMLDivElement>
}): React.JSX.Element {
  const line = (
    <div
      ref={viewportRef}
      className={cn('flex w-full min-w-0 rounded-sm', !row.disabled && 'hover:bg-accent')}
    >
      <ActivityRowButton nested={{ settled: false }} {...row} />
    </div>
  )
  if (!tip) {
    return line
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{line}</TooltipTrigger>
      <TooltipContent side="bottom" align="start">
        {tip}
      </TooltipContent>
    </Tooltip>
  )
}

/** A long host and path loses its middle, so the last path segment stays readable. */
function MiddleTruncated({ text }: { text: string }): React.JSX.Element {
  const cut = text.lastIndexOf('/') + 1
  return (
    <span className="flex min-w-0">
      <span className="min-w-0 truncate">{text.slice(0, cut)}</span>
      <span className="max-w-[60%] shrink-0 truncate">{text.slice(cut)}</span>
    </span>
  )
}

export { useOpenBotItemFile, useOpenWeb }

function WebRow({ row }: { row: Extract<BotItemLinkRow, { kind: 'web' }> }): React.JSX.Element {
  const openWeb = useOpenWeb()
  return (
    <LinkRow
      icon={
        row.brand ? (
          <BotAppBrandLogo app={{ id: row.brand }} size="xs" />
        ) : (
          <Link2 className="size-3.5 text-muted-foreground" />
        )
      }
      title={
        row.linear ? (
          <HoverScrollText>{row.title}</HoverScrollText>
        ) : (
          <MiddleTruncated text={row.title} />
        )
      }
      tip={row.tip}
      onClick={(event) => openWeb(row.url, event)}
    />
  )
}

function FileRow({
  row,
  fileContext
}: {
  row: Extract<BotItemLinkRow, { kind: 'file' }>
  fileContext: BotItemFileContext | undefined
}): React.JSX.Element {
  const openFile = useOpenBotItemFile(fileContext)
  return (
    <LinkRow
      icon={<FileText className="size-3.5 text-muted-foreground" />}
      title={<HoverScrollText>{row.name}</HoverScrollText>}
      tip={row.path}
      disabled={!fileContext}
      onClick={(event) => openFile(row.path, event)}
    />
  )
}

function Row({
  bot,
  chat,
  row,
  fileContext
}: {
  bot: Bot
  chat: string
  row: BotItemLinkRow
  fileContext: BotItemFileContext | undefined
}): React.JSX.Element {
  const t = useTranslate()
  const onLinkOpened = useBotItemLinkOpened()
  const openWeb = useOpenWeb()
  switch (row.kind) {
    case 'worker':
      return (
        <BotChatTreeWorkerRow
          bot={bot}
          worker={botItemWorkerRow(row.link)}
          chat={chat}
          onAfterOpen={onLinkOpened ?? undefined}
        />
      )
    case 'github':
      return (
        <LinkRow
          icon={<Link2 className="size-3.5" />}
          title={row.url}
          onClick={(event) => openWeb(row.url, event)}
        />
      )
    case 'server-pr':
      return (
        <LinkRow
          icon={<GitPullRequest className="size-3.5 text-muted-foreground" />}
          title={
            <span className="text-muted-foreground">
              {t('bots.items.link.serverPr', 'PR not shown for server work yet')}
            </span>
          }
          disabled
        />
      )
    case 'web':
      return <WebRow row={row} />
    case 'file':
      return <FileRow row={row} fileContext={fileContext} />
    case 'automation':
      return <AutomationRow bot={bot} row={row} />
  }
}

function AutomationRow({
  bot,
  row
}: {
  bot: Bot
  row: Extract<BotItemLinkRow, { kind: 'automation' }>
}): React.JSX.Element {
  const t = useTranslate()
  const { facts } = useItemAutomation(bot, row.ref)
  return (
    <LinkRow
      icon={<Hourglass className="size-3.5 text-muted-foreground" />}
      title={itemAutomationLabel(row, facts, t)}
      tip={t('bots.items.link.automationOn', 'Will wake the agent for this item')}
    />
  )
}

export function BotItemLinks({
  bot,
  links,
  chat
}: {
  bot: Bot
  links: readonly BotItemLinkView[]
  /** The item's chat, as the worker row's hover card names it. */
  chat: string
}): React.JSX.Element {
  return <BotItemLinkRowList bot={bot} links={links} chat={chat} />
}

/** An item's links as rows, newest page first; each Show more adds the next older page. */
export function BotItemLinkRowList({
  bot,
  links,
  chat
}: {
  bot: Bot
  links: readonly BotItemLinkView[]
  chat: string
}): React.JSX.Element {
  const t = useTranslate()
  const fileContext = useBotItemFileContext(bot)
  const [shown, setShown] = useState(BOT_ITEM_LINK_ROWS)
  const { rows, more } = useMemo(() => botItemLinkPage(links, shown), [links, shown])
  return (
    <div className="flex flex-col">
      {rows.map((row) => (
        <Row key={row.key} bot={bot} chat={chat} row={row} fileContext={fileContext} />
      ))}
      {more > 0 ? (
        <button
          type="button"
          className="self-start px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => setShown(shown + BOT_ITEM_LINK_ROWS)}
        >
          {t('bots.items.group.showMore', 'Show {{count}} more', { count: more })}
        </button>
      ) : null}
    </div>
  )
}

export function useBotItemFileContext(bot: RoutableBotHome, sourceTabId = '') {
  const context = useBotGroupFileContexts(noFolders, bot, sourceTabId).get(bot.id)
  const { id, hostId, folderWorkspaceId } = bot
  return useMemo(() => {
    if (!context) {
      return undefined
    }
    const ownerBot = { id, hostId, folderWorkspaceId }
    const openInOwnerWindow = createBotItemOwnerRoute(ownerBot, false)
    return {
      ...context,
      ownerBot,
      fileLinkContext: { ...context.fileLinkContext, openInOwnerWindow }
    }
  }, [context, id, hostId, folderWorkspaceId])
}
