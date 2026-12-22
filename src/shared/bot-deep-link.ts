/** `orca://bot/<botId>` opens the bot's Home; `&botItem=<n>` opens that item instead. */
export type BotDeepLink = {
  botId: string
  sessionId?: string
  /** A chat timeline item in `sessionId`. */
  itemId?: string
  /** A piece of the bot's tracked work, by its number on the owner's computer (`&botItem=<n>`). */
  botItem?: number
}

/** A pulled bot link: main focused its terminal, the renderer opens its chat, or it is gone. */
export type BotDeepLinkOutcome =
  | { kind: 'chat'; workspaceId: string; sessionId: string; itemId?: string }
  | { kind: 'home'; botId: string }
  | { kind: 'missing' }
  | { kind: 'bot-share'; shareId: string }
  | { kind: 'bot-item'; botId: string; botItem: number }

const BOT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/
const BOT_ITEM_PATTERN = /^[1-9]\d{0,9}$/

export function parseBotDeepLink(value: string): BotDeepLink | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'orca:' || url.host !== 'bot') {
    return null
  }
  const botId = url.pathname.match(/^\/([^/]+)\/?$/)?.[1]
  if (!botId || !BOT_ID_PATTERN.test(botId)) {
    return null
  }
  const botItemParam = url.searchParams.get('botItem')
  if (botItemParam !== null && !BOT_ITEM_PATTERN.test(botItemParam)) {
    return null
  }
  const botItem = botItemParam === null ? {} : { botItem: Number(botItemParam) }
  return { botId, ...botItem }
}

export function formatBotDeepLink({ botId, botItem }: BotDeepLink): string {
  const url = new URL(`orca://bot/${botId}`)
  if (botItem !== undefined) {
    url.searchParams.set('botItem', String(botItem))
  }
  return url.toString()
}
