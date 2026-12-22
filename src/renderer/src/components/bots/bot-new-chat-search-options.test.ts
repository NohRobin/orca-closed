import { describe, expect, it } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { findMatchingTabAgentLaunchOptions } from '../tab-bar/create-entry/tab-agent-launch-options'
import { buildBotNewChatSearchOptions } from './bot-new-chat-search-options'

const bot: Bot = {
  id: 'release-helper',
  name: 'Release helper',
  hostId: 'local',
  folder: 'release-helper',
  folderWorkspaceId: 'fw-release-helper',
  agent: 'claude',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  chatSessionId: 'release-helper-chat',
  createdAt: 0,
  updatedAt: 0
}

const options = buildBotNewChatSearchOptions(bot, [
  { agent: 'claude' },
  { agent: 'opencode', unavailable: 'not-on-host' }
])

const search = (query: string): string[] =>
  findMatchingTabAgentLaunchOptions(query, options).map((option) => option.label)

describe('buildBotNewChatSearchOptions', () => {
  it('finds the side chat by any of the agent’s names', () => {
    expect(search('claude')).toEqual(['Claude Code'])
    expect(search('claude code')).toEqual(['Claude Code'])
  })

  it('does not offer New Home Chat in search results', () => {
    expect(search('home')).toEqual([])
    expect(search('new home chat')).toEqual([])
  })

  it('finds nothing for a word no chat has', () => {
    expect(search('readme')).toEqual([])
    // One keystroke is too little to pick an agent, as in any other workspace.
    expect(search('c')).toEqual([])
  })

  it('launches through the bot and says why a chat cannot start', () => {
    const [claude, , cursor] = options
    expect(claude?.botChat).toEqual({ bot, agent: 'claude' })
    expect(cursor).toMatchObject({ disabled: true, botChat: { agent: 'opencode' } })
    expect(cursor?.reason).toBeTruthy()
  })
})
