export type { BotAppCategory } from '../../../../../shared/bots/bot-mcp-apps'

export function matchesAppQuery(query: string, ...texts: string[]): boolean {
  const needle = query.trim().toLocaleLowerCase()
  return !needle || texts.some((text) => text.toLocaleLowerCase().includes(needle))
}
