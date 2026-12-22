// Links a bot's own skills into its home before each session launch.
import type { AgentSessionRecord } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { Bot, BotAgent } from '../../shared/bot-types'
import { botHomeFolder } from './bot-home'
import { linkBotOwnSkills } from './bot-own-skills'
import { botSessionAgent } from './bot-preamble'

export function createBotOwnSkillsLaunch(deps: {
  botOfRecord: (record: Pick<AgentSessionRecord, 'location'>) => Bot | null
  scrubToolSecrets?: (bot: Bot, agent?: BotAgent) => Promise<void>
  platform: NodeJS.Platform
}): (record: AgentSessionRecord) => Promise<void> {
  return async (record) => {
    const bot = deps.botOfRecord(record)
    if (!bot) {
      return
    }
    const agent = botSessionAgent(bot.agent, record.provider)
    await deps.scrubToolSecrets?.(bot, agent)
    await linkBotOwnSkills(botHomeFolder(bot), { agent, platform: deps.platform }).catch(
      (error: unknown) => {
        console.warn("[bots] the bot's own skills could not be linked", bot.id, error)
      }
    )
  }
}
