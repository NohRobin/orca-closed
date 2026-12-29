import { expect, it } from 'vitest'
import type { TuiAgent } from '../catalog/tui-agent'
import {
  agentInstallOfferCandidates,
  agentPickerOpeningAgent,
  isAgentMenuZeroReady,
  listAgentMenuRows,
  listAgentPickerEntries,
  listedAgentIds
} from './agent-launch-picker-listing'
import { agentPickerEntriesFromRows, type AgentPickerEntry } from './agent-launch-picker'
import { buildNewTabAgentMenuRows, type NewTabAgentMenuRow } from './agent-launch-picker-rows'

it('lists only agents the host can launch until a search names another', () => {
  const entry = (label: string, row: AgentPickerEntry['rows'][number]): AgentPickerEntry => ({
    agent: row.agent,
    label,
    rows: [row],
    surfaces: row.kind === 'chat-unavailable' ? [] : ['chat'],
    defaultSurface: 'chat',
    terminal: {},
    structured: {},
    catalog: { origin: 'unknown' }
  })
  const notInstalled = [
    entry('OpenCode 2', { kind: 'chat', agent: 'opencode2', setup: true }),
    entry('Claude Teams', {
      kind: 'chat-unavailable',
      agent: 'claude-agent-teams',
      reason: 'not-installed'
    })
  ]
  const entries = [
    entry('Claude', { kind: 'chat', agent: 'claude' }),
    entry('OpenCode', { kind: 'cli', agent: 'opencode' }),
    ...notInstalled
  ]
  const listed = (...args: Parameters<typeof listAgentPickerEntries>) =>
    listAgentPickerEntries(...args).map((row) => row.label)
  expect(listed(entries, '')).toEqual(['Claude', 'OpenCode'])
  expect(listed(entries, 'opencode 2')).toEqual(['OpenCode 2'])
  // `kept` stays only when it has a launchable surface; an unlaunchable default is dropped.
  expect(listed(entries, ' ', ['opencode2'])).toEqual(['Claude', 'OpenCode', 'OpenCode 2'])
  expect(listed(entries, ' ', ['claude-agent-teams'])).toEqual(['Claude', 'OpenCode'])
  expect(listed(notInstalled, '')).toEqual(['OpenCode 2', 'Claude Teams'])
  // Every kept agent stays, as the pane shown and the agent running.
  expect(listed(entries, '', ['claude', 'opencode2'])).toEqual(['Claude', 'OpenCode', 'OpenCode 2'])

  // A ready form agent opens first; an unready one yields to `kept`, then to the first ready agent.
  expect(agentPickerOpeningAgent(entries, 'opencode', 'opencode2')).toBe('opencode')
  expect(agentPickerOpeningAgent(entries, 'claude-agent-teams', 'opencode2')).toBe('opencode2')
  expect(agentPickerOpeningAgent(entries, 'claude-agent-teams')).toBe('claude')
  expect(agentPickerOpeningAgent(notInstalled, 'claude-agent-teams')).toBe('claude-agent-teams')
  expect(agentPickerOpeningAgent([], 'claude-agent-teams')).toBe('claude-agent-teams')
})

it('detects 0-ready settled menus and filters disabled install offer candidates', () => {
  expect(isAgentMenuZeroReady(undefined)).toBe(false)
  expect(isAgentMenuZeroReady({ state: 'loading' })).toBe(false)
  expect(isAgentMenuZeroReady({ state: 'settled', rows: [] })).toBe(true)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [
        { kind: 'chat', agent: 'claude', setup: true },
        { kind: 'chat-unavailable', agent: 'opencode', reason: 'not-installed' }
      ]
    })
  ).toBe(true)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [],
      detection: { detectedIds: null, detectionFailed: true, needsServerUpdate: false }
    })
  ).toBe(false)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [],
      detection: { detectedIds: [], detectionFailed: false, needsServerUpdate: true }
    })
  ).toBe(false)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [{ kind: 'cli', agent: 'opencode' }]
    })
  ).toBe(false)
  expect(agentInstallOfferCandidates(undefined)).toEqual(['claude', 'opencode'])
  expect(agentInstallOfferCandidates(['claude'])).toEqual(['opencode'])
})

it('omits setup-only chats unsearched and agrees agent-for-agent with listAgentPickerEntries', () => {
  const installed: TuiAgent[] = ['claude', 'opencode']
  const roster: TuiAgent[] = ['claude', 'opencode', 'opencode2']
  const rows = buildNewTabAgentMenuRows({
    settings: { agentDefaultSurface: 'chat', disabledTuiAgents: [] },
    detectedOnHost: installed,
    chatAgents: roster,
    chatProgram: (agent) => (installed.includes(agent) ? 'available' : 'installable'),
    hostChatAnswer: () => 'yes',
    offerAgentSetup: true,
    hostPlatform: 'linux'
  })
  const entries = agentPickerEntriesFromRows(
    rows,
    installed,
    () => ({ terminal: {}, structured: {} }),
    (agent) => agent,
    undefined
  )

  const listedRows = listAgentMenuRows(rows)
  const listedEntries = listAgentPickerEntries(entries, '')

  expect(listedRows.some((row) => row.kind === 'chat' && row.setup)).toBe(false)
  expect([...new Set(listedRows.map((row) => row.agent))]).toEqual(['claude', 'opencode'])
  expect([...new Set(listedRows.map((row) => row.agent))]).toEqual(
    listedEntries.map((entry) => entry.agent)
  )

  // A typed query keeps setup rows; a host with nothing ready keeps all rows.
  expect(
    listAgentMenuRows(rows, 'opencode2').some(
      (row) => row.agent === 'opencode2' && row.kind === 'chat' && row.setup
    )
  ).toBe(true)
  const setupOnly: NewTabAgentMenuRow[] = [
    { kind: 'chat', agent: 'opencode2', setup: true },
    { kind: 'chat-unavailable', agent: 'claude-agent-teams', reason: 'not-installed' }
  ]
  expect(listAgentMenuRows(setupOnly)).toEqual(setupOnly)

  // `kept` retains a launchable agent (setup chat) but drops an unlaunchable chat-unavailable one.
  const mixed: NewTabAgentMenuRow[] = [
    { kind: 'chat', agent: 'claude' },
    { kind: 'chat', agent: 'opencode2', setup: true },
    { kind: 'chat-unavailable', agent: 'claude-agent-teams', reason: 'not-installed' }
  ]
  expect(listAgentMenuRows(mixed, '', 'opencode2').map((row) => row.agent)).toEqual([
    'claude',
    'opencode2'
  ])
  expect(listAgentMenuRows(mixed, '', 'claude-agent-teams').map((row) => row.agent)).toEqual([
    'claude'
  ])
})

it('listedAgentIds returns enabled detected agents, is null-safe, keeps kept, and agrees with menu/picker listing', () => {
  const detected = ['opencode', 'claude', 'opencode2', 'unknown-agent']
  const disabled: TuiAgent[] = ['opencode2']

  expect(listedAgentIds({ detected, disabled })).toEqual(['claude', 'opencode'])
  expect(listedAgentIds({ detected: null, disabled })).toEqual([])
  expect(listedAgentIds({ detected: undefined, disabled })).toEqual([])
  expect(listedAgentIds({ detected: ['claude'], disabled: ['claude'], kept: 'claude' })).toEqual([
    'claude'
  ])
  expect(listedAgentIds({ detected: null, disabled, kept: 'opencode2' })).toEqual(['opencode2'])
  expect(listedAgentIds({ detected: ['claude'], disabled, kept: ['claude', 'opencode2'] })).toEqual(
    ['claude', 'opencode2']
  )

  // Agrees with listAgentMenuRows and listAgentPickerEntries when CLI-installed agents are listed.
  const rows = buildNewTabAgentMenuRows({
    settings: { agentDefaultSurface: 'terminal', disabledTuiAgents: disabled },
    detectedOnHost: ['opencode', 'claude', 'opencode2'],
    chatAgents: ['claude', 'opencode', 'opencode2'],
    chatProgram: (agent) =>
      agent === 'claude' || agent === 'opencode' ? 'available' : 'installable',
    hostChatAnswer: () => 'yes',
    offerAgentSetup: true,
    hostPlatform: 'linux'
  })
  const entries = agentPickerEntriesFromRows(
    rows,
    ['opencode', 'claude', 'opencode2'],
    () => ({ terminal: {}, structured: {} }),
    (agent) => agent,
    undefined
  )
  const listed = listedAgentIds({ detected, disabled })
  expect(listed).toEqual([...new Set(listAgentMenuRows(rows).map((row) => row.agent))])
  expect(listed).toEqual(listAgentPickerEntries(entries, '').map((entry) => entry.agent))
})
