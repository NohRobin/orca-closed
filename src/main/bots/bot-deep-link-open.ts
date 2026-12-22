import type { BotDeepLink, BotDeepLinkOutcome } from '../../shared/bot-deep-link'

/**
 * A bare link opens the bot's Home and an item link opens that item in the renderer.
 */
export async function openBotDeepLink(
  _store: unknown,
  link: BotDeepLink,
  _workers?: (
    sessionId: string
  ) => Promise<readonly { host: string; chatSessionId: string | null; worktreeId: string | null }[]>
): Promise<BotDeepLinkOutcome> {
  if (link.botItem !== undefined) {
    return { kind: 'bot-item', botId: link.botId, botItem: link.botItem }
  }
  return { kind: 'home', botId: link.botId }
}
