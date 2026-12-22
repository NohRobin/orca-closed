// An agent's card (agent-card-contract.ts) from its own picture, and back to the avatar fields
// a teammate's Orca draws it with.
import { mascotAvatar, parseBotAvatar } from '../bot-avatar'
import type { Bot } from '../bot-types'
import { AGENT_CARD_SERVICES, type AgentCard, type AgentCardService } from './agent-card-contract'
import { BotAvatarColorSchema } from './bot-avatar-color'
import { BotStoredOutfitSchema } from './bot-avatar-outfit'

type CardSource = Pick<Bot, 'avatar' | 'avatarColor' | 'avatarOutfit'>

export function agentCardOf(agent: CardSource): AgentCard | undefined {
  const picture = parseBotAvatar(agent.avatar)
  const card: AgentCard = {
    ...(picture?.kind === 'mascot'
      ? {
          mascot: picture.id,
          ...(agent.avatarColor ? { color: agent.avatarColor } : {}),
          ...(agent.avatarOutfit ? { outfit: agent.avatarOutfit } : {})
        }
      : {})
  }
  return Object.keys(card).length > 0 ? card : undefined
}

export function agentCardAvatar(
  card: AgentCard | undefined
): Pick<Bot, 'avatar' | 'avatarColor' | 'avatarOutfit'> {
  const picture = card?.mascot ? parseBotAvatar(`mascot:${card.mascot}`) : null
  if (picture?.kind !== 'mascot') {
    return { avatar: null }
  }
  const color = BotAvatarColorSchema.safeParse(card?.color)
  const outfit = BotStoredOutfitSchema.safeParse(card?.outfit)
  return {
    avatar: mascotAvatar(picture.id),
    ...(color.success ? { avatarColor: color.data } : {}),
    ...(outfit.success ? { avatarOutfit: outfit.data } : {})
  }
}

export function agentCardServices(card: AgentCard | undefined): AgentCardService[] {
  const named = new Set(card?.services ?? [])
  return AGENT_CARD_SERVICES.filter((service) => named.has(service))
}
