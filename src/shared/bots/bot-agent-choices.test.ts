import { describe, expect, it } from 'vitest'
import {
  buildNewTabAgentMenuRows,
  type NewTabAgentMenuRow
} from '../agent-launch/picker/agent-launch-picker-rows'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import {
  botAgentChoices,
  botHomeOffers,
  botAgentsNotRunnable,
  botNewChatAgents,
  hostNewChatAgents,
  newBotAgent,
  readyBotDefaultAgent,
  type BotAgentMenuModel
} from './bot-agent-choices'

const settled = (
  rows: NewTabAgentMenuRow[],
  detectedIds: string[] | null = rows.map((row) => row.agent)
): Extract<BotAgentMenuModel, { state: 'settled' }> => ({
  state: 'settled',
  rows,
  detection: { detectedIds }
})

describe('botNewChatAgents', () => {
  it('lists nothing while the menu is still learning the host', () => {
    expect(botNewChatAgents({ agent: 'claude' }, { state: 'loading' })).toEqual([])
  })

  it('lists the agents that start here as the + menu does, the bot’s own first', () => {
    const model = settled(
      [
        { kind: 'chat', agent: 'claude' },
        { kind: 'cli', agent: 'opencode', chat: true },
        { kind: 'chat-unavailable', agent: 'opencode2', reason: 'not-on-host' },
        // Offers to install the agent first: not one the user has.
        { kind: 'chat', agent: 'claude-agent-teams', setup: true }
      ],
      ['claude', 'opencode', 'opencode2']
    )
    // OpenCode 2's chat can't start here, so like the + menu it waits for a search.
    expect(botNewChatAgents({ agent: 'opencode' }, model)).toEqual([
      { agent: 'opencode' },
      { agent: 'claude' }
    ])
    expect(botNewChatAgents({ agent: 'opencode' }, model, true)).toEqual([
      { agent: 'opencode' },
      { agent: 'claude' },
      { agent: 'opencode2', unavailable: 'not-on-host' }
    ])
  })

  it('lists every agent when none starts a side chat, and never offers one that can’t', () => {
    const noneStarts = settled([
      { kind: 'chat-unavailable', agent: 'opencode', reason: 'too-old' },
      { kind: 'cli', agent: 'opencode' },
      { kind: 'chat-unavailable', agent: 'claude', reason: 'windows' },
      { kind: 'cli', agent: 'claude' }
    ])
    expect(botNewChatAgents({ agent: 'claude' }, noneStarts)).toEqual([
      { agent: 'claude', unavailable: 'windows' },
      { agent: 'opencode', unavailable: 'too-old' }
    ])
    // The bot's own agent alone, still never startable: a CLI with no chat, or one to install first.
    expect(
      botNewChatAgents({ agent: 'opencode2' }, settled([{ kind: 'cli', agent: 'opencode2' }]))
    ).toEqual([{ agent: 'opencode2', unavailable: 'not-on-host' }])
    const installFirst = settled([{ kind: 'chat', agent: 'claude', setup: true }], [])
    expect(botNewChatAgents({ agent: 'claude' }, installFirst, true)).toEqual([
      { agent: 'claude', unavailable: 'not-installed' }
    ])
  })

  it('keeps a CLI too old for chat listed, disabled, and never an agent with no chat', () => {
    const model = settled([
      { kind: 'chat', agent: 'claude' },
      { kind: 'chat-unavailable', agent: 'opencode', reason: 'too-old' },
      { kind: 'cli', agent: 'opencode' },
      { kind: 'chat-unavailable', agent: 'opencode2', reason: 'not-on-host' },
      { kind: 'cli', agent: 'opencode2' },
      // An installed CLI with no chat at all: a bot can't run it.
      { kind: 'cli', agent: 'claude-agent-teams' }
    ])
    expect(botNewChatAgents({ agent: 'claude' }, model)).toEqual([
      { agent: 'claude' },
      { agent: 'opencode', unavailable: 'too-old' }
    ])
    expect(hostNewChatAgents(model)).toEqual([
      { agent: 'claude' },
      { agent: 'opencode2', unavailable: 'not-on-host' },
      { agent: 'opencode', unavailable: 'too-old' }
    ])
  })

  it('leaves out agents disabled in Agent settings', () => {
    const rows = buildNewTabAgentMenuRows({
      settings: { disabledTuiAgents: ['opencode'] },
      detectedOnHost: ['claude', 'opencode'],
      chatAgents: ['claude', 'opencode'],
      hostChatAnswer: () => 'yes',
      chatProgram: () => 'available'
    })
    const agents = botNewChatAgents({ agent: 'claude' }, settled(rows, ['claude', 'opencode'])).map(
      (entry) => entry.agent
    )
    expect(agents).toContain('claude')
    expect(agents).not.toContain('opencode')
  })

  it('falls back to the bot’s own agent when none is enabled', () => {
    const setupOnly = settled([{ kind: 'chat', agent: 'opencode', setup: true }], [])
    expect(botNewChatAgents({ agent: 'claude' }, setupOnly)).toEqual([
      { agent: 'claude', unavailable: 'not-installed' }
    ])
    expect(botNewChatAgents({ agent: 'claude' }, settled([], null))).toEqual([
      { agent: 'claude', unavailable: 'check-failed' }
    ])
  })
})

it('offers its owner every workspace tab, and this computer’s agents', () => {
  const here = settled([{ kind: 'chat', agent: 'claude' }])
  expect(botHomeOffers({ agent: 'claude' }, here, null)).toEqual({
    agents: [{ agent: 'claude' }],
    searchAgents: [{ agent: 'claude' }],
    workspaceTabs: 'all'
  })
})

it('offers a shared agent its owner’s agents, its own first, and a teammate’s tabs', () => {
  // This computer's own agents don't matter: the chat runs on the owner's.
  const here = settled([{ kind: 'chat', agent: 'claude' }])
  const ownerAgents = [{ agent: 'claude' as const }, { agent: 'opencode' as const }]
  expect(botHomeOffers({ agent: 'opencode' }, here, { ownerAgents })).toEqual({
    agents: [{ agent: 'opencode' }, { agent: 'claude' }],
    searchAgents: [{ agent: 'opencode' }, { agent: 'claude' }],
    workspaceTabs: 'teammate'
  })
  // Until the owner's computer answers, the agent's own.
  expect(botHomeOffers({ agent: 'opencode' }, here, { ownerAgents: null }).agents).toEqual([
    { agent: 'opencode' }
  ])
})

describe('botAgentChoices', () => {
  it('never offers an agent the host lacks as the first choice when installed agents are required', () => {
    // A WSL distro without Linux agents: only chats that would install one first.
    const setupOnly = settled(
      [
        { kind: 'chat', agent: 'opencode', setup: true },
        { kind: 'chat', agent: 'claude', setup: true }
      ],
      []
    )
    expect(botAgentChoices(setupOnly, undefined, true)).toEqual([])
    const mixed = settled([
      { kind: 'chat', agent: 'claude', setup: true },
      { kind: 'cli', agent: 'opencode', chat: true }
    ])
    expect(botAgentChoices(mixed, undefined, true)).toEqual(['opencode'])
  })
})

describe('readyBotDefaultAgent', () => {
  it('keeps a ready default, not one whose chat installs it first', () => {
    const model = settled([
      { kind: 'chat', agent: 'claude' },
      { kind: 'chat', agent: 'opencode', setup: true }
    ])
    const choices = botAgentChoices(model)
    expect(newBotAgent(choices, readyBotDefaultAgent(model, 'opencode'))).toBe('claude')
    expect(newBotAgent(choices, readyBotDefaultAgent(model, 'claude'))).toBe('claude')
    const ready = settled([
      { kind: 'chat', agent: 'claude' },
      { kind: 'cli', agent: 'opencode', chat: true }
    ])
    expect(newBotAgent(botAgentChoices(ready), readyBotDefaultAgent(ready, 'opencode'))).toBe(
      'opencode'
    )
  })

  it('picks an installed agent over higher-priority ones New bot only offers to install', () => {
    const menu = (detectedOnHost: TuiAgent[]): BotAgentMenuModel =>
      settled(
        buildNewTabAgentMenuRows({
          settings: { agentDefaultSurface: 'chat' },
          detectedOnHost,
          chatAgents: ['claude', 'opencode', 'opencode2'],
          hostChatAnswer: () => 'yes',
          chatProgram: (agent) => (detectedOnHost.includes(agent) ? 'available' : 'missing'),
          offerAgentSetup: true,
          hostPlatform: 'darwin'
        }),
        detectedOnHost
      )
    const opencode2Only = menu(['opencode2'])
    const choices = botAgentChoices(opencode2Only)
    expect(choices).toEqual(['claude', 'opencode', 'opencode2'])
    for (const hostDefault of [undefined, 'claude', 'opencode2']) {
      expect(newBotAgent(choices, readyBotDefaultAgent(opencode2Only, hostDefault))).toBe(
        'opencode2'
      )
    }
    // With nothing installed, the install-first offers are all there is.
    const none = menu([])
    expect(newBotAgent(botAgentChoices(none), readyBotDefaultAgent(none, undefined))).toBe('claude')
  })
})

describe('botAgentsNotRunnable', () => {
  it('counts an agent New bot would only install first as not installed, for a card that asks for it', () => {
    const rows = buildNewTabAgentMenuRows({
      settings: { disabledTuiAgents: ['opencode'] },
      detectedOnHost: ['claude', 'opencode'],
      chatAgents: ['claude', 'opencode'],
      hostChatAnswer: () => 'yes',
      chatProgram: () => 'available'
    })
    const model = settled(
      [...rows, { kind: 'chat', agent: 'opencode2', setup: true }],
      ['claude', 'opencode']
    )
    expect(botAgentChoices(model)).toContain('opencode2')
    const missing = botAgentsNotRunnable(model)
    expect(missing.claude).toBeUndefined()
    expect(missing.opencode2).toBe('not-installed')
    expect(missing.opencode).toBe('off')
  })
})
