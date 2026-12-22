import type { Bot } from './bot-types'

export function stampBotLinkOwners(
  _previous: Bot,
  next: Bot,
  _accountUserId: () => string | null
): Bot {
  return next
}
