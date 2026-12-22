import type { BotMember } from '../bot-types'

export function botMemberAvatarUrl(member: BotMember): string | null {
  return member.avatarUrl ?? null
}
