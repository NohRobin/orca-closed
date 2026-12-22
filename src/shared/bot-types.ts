import {
  BOT_AGENTS,
  BotSchema,
  type Bot,
  type BotAgent,
  type BotMember
} from './bots/bot-record-schemas'

export {
  BOT_HELD_BACK_AGENTS,
  BOT_AGENTS,
  BOT_NEW_AGENT_PRIORITY,
  BOT_NAME_MAX_LENGTH,
  BOT_HANDED_PAIRED_WORKSPACES_MAX,
  BOT_MAX_MEMBERS,
  BotNameSchema,
  NewBotNameSchema,
  BotMemberSchema,
  BotNotificationsSchema,
  BOT_MAX_SKILL_PROJECTS,
  BotItemsStaleSchema,
  BOT_ITEMS_STALE_CHOICES,
  BotSchema,
  type BotAgent,
  type BotItemsStale,
  type BotMember,
  type BotNotifications,
  type Bot
} from './bots/bot-record-schemas'

export function isBotAgent(agent: string): agent is BotAgent {
  return BOT_AGENTS.some((entry) => entry === agent)
}

/** Memory upkeep runs tool-free, so every bot agent runs it; Look around is `lookAroundSupported`. */
export function tidyUpSupported(agent: string): boolean {
  return isBotAgent(agent)
}

export const UNNAMED_BOT_NAME = 'New bot'

/** `requested`, or with none "New bot", else the first free "New bot 2", "New bot 3"… among `bots`. */
export function newBotName(requested: string, bots: readonly { name: string }[]): string {
  if (requested.trim()) {
    return requested.trim()
  }
  const used = new Set(bots.map((bot) => bot.name.toLowerCase()))
  let name = UNNAMED_BOT_NAME
  for (let n = 2; used.has(name.toLowerCase()); n += 1) {
    name = `${UNNAMED_BOT_NAME} ${n}`
  }
  return name
}

export function botMemberSource(member: BotMember): string {
  return member.source ?? 'orca'
}

export function botMembersFrom(members: readonly BotMember[], source: string): BotMember[] {
  return members.filter((member) => botMemberSource(member) === source)
}

export type BotMemberKey = Pick<BotMember, 'id' | 'workspaceId'> & { source: string }

export function withoutBotMember(members: readonly BotMember[], key: BotMemberKey): BotMember[] {
  return members.filter(
    (member) =>
      member.id !== key.id ||
      botMemberSource(member) !== key.source ||
      (key.workspaceId !== undefined && member.workspaceId !== key.workspaceId)
  )
}

/** Keep the original rows for share migration and preserve rejected data without exposing it as a Bot. */
export function partitionPersistedBots(
  records: readonly unknown[],
  retry: readonly unknown[]
): {
  bots: Bot[]
  shareRecords: unknown[]
  unreadable: unknown[]
} {
  const bots: Bot[] = []
  const shareRecords: unknown[] = []
  const unreadable: unknown[] = []
  const seen = new Set<string>()
  for (const source of [records, retry]) {
    for (const candidate of source) {
      const parsed = BotSchema.safeParse(candidate)
      if (!parsed.success) {
        unreadable.push(candidate)
        continue
      }
      const duplicate = seen.has(parsed.data.id)
      // Old previews merged shares from duplicate live records, but a recovered copy must not grant access.
      if (!duplicate || source === records) {
        shareRecords.push(candidate)
      }
      if (!duplicate) {
        seen.add(parsed.data.id)
        bots.push(parsed.data)
      }
    }
  }
  return { bots, shareRecords, unreadable }
}

export { botFolderName } from './bots/bot-folder-name'
