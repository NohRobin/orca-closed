import { afterEach, describe, expect, it } from 'vitest'
import { agentCliUpdateDefinition, agentCliUpdaterLimits } from './agent-cli-update-agents'
import { latestReleaseFor, updatePlan } from './agent-cli-update-plan'
import type { OwnAgentCli } from './agent-cli-own-install'
import { UPDATER_MAX_MS } from './agent-cli-updater-process'

const claude = agentCliUpdateDefinition('claude')
const STABLE_CASK = '/opt/homebrew/Caskroom/claude-code/2.1.326/claude'
const platform = process.platform
const OFFLINE_UPDATE_PLAN = {
  runnable: false,
  command: expect.stringContaining('company-distributed installer'),
  message: expect.stringContaining('company-distributed installer')
}

afterEach(() => {
  Object.defineProperty(process, 'platform', { configurable: true, value: platform })
})

describe('claude update plan', () => {
  it.each([
    '/opt/homebrew/Caskroom/claude-code@latest/2.1.330/claude',
    STABLE_CASK,
    '/opt/homebrew/Cellar/mise/2026.11.0/bin/mise',
    'C:\\Users\\a\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\\claude.exe'
  ])(
    '%s uses offline company installer guidance instead of internet update commands',
    (realPath) => {
      const plan = claude.plan('2.1.323', realPath)
      expect(plan).toEqual(OFFLINE_UPDATE_PLAN)
      expect(plan.runnable).toBe(false)
      if (!plan.runnable) {
        expect(plan.command).not.toMatch(/winget|brew|curl|irm|npm install/i)
      }
    }
  )
})

describe('claude release source', () => {
  it.each([
    ['/nvm/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe', { kind: 'claude-npm' }],
    [
      'C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe',
      { kind: 'claude-npm' }
    ],
    ['/Users/a/.local/share/claude/versions/2.1.339', { kind: 'claude' }],
    ['C:\\Users\\a\\.local\\bin\\claude.exe', { kind: 'claude' }],
    // A cask install compares with the version its cask serves.
    [STABLE_CASK, { kind: 'homebrew-cask', cask: 'claude-code' }],
    [
      '/opt/homebrew/Caskroom/claude-code@latest/2.1.332/claude',
      { kind: 'homebrew-cask', cask: 'claude-code@latest' }
    ]
  ])('%s', (realPath, source) => {
    expect(claude.latest('2.1.332', realPath)).toEqual(source)
  })
})

describe('Homebrew-owned installs', () => {
  const BREW = '/home/linuxbrew/.linuxbrew'
  const formula = (name: string) => ({ kind: 'homebrew-formula', formula: name })
  const npm = (name: string) => ({ kind: 'npm', package: name })

  it.each([
    [
      'opencode',
      'linux',
      '2.5.0',
      `${BREW}/Cellar/opencode/2.5.0/bin/opencode`,
      formula('opencode')
    ],
    // The tap's OpenCode 1 shares the keg name and never moves to Homebrew Core's 2.x.
    [
      'opencode',
      'darwin',
      '1.19.5',
      '/opt/homebrew/Cellar/opencode/1.19.5/bin/opencode',
      npm('opencode-ai')
    ]
  ] as const)('%s on %s, %s at %s', (agent, os, installed, realPath, source) => {
    Object.defineProperty(process, 'platform', { configurable: true, value: os })
    const definition = agentCliUpdateDefinition(agent)
    expect(definition.latest(installed, realPath)).toEqual(source)
    expect(definition.plan(installed, realPath)).toEqual(OFFLINE_UPDATE_PLAN)
  })
})

describe('Volta-owned installs', () => {
  const VOLTA = 'C:\\Users\\a\\AppData\\Local\\Volta'

  it.each([
    ['opencode2', '2.4.2', `${VOLTA}\\bin\\opencode2.cmd`],
    ['opencode', '2.4.2', `${VOLTA}\\bin\\opencode.cmd`],
    ['opencode', '1.19.6', `${VOLTA}\\bin\\opencode.cmd`],
    [
      'opencode2',
      '2.4.2',
      'C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@opencode\\cli\\bin\\opencode2.exe'
    ]
  ] as const)(
    '%s %s at %s never returns volta or self-update commands',
    (agent, installed, realPath) => {
      expect(agentCliUpdateDefinition(agent).plan(installed, realPath)).toEqual(OFFLINE_UPDATE_PLAN)
    }
  )
})

describe('installs this account cannot write', () => {
  const found = (realPath: string, command = 'cli'): OwnAgentCli => ({
    program: '/usr/bin/cli',
    realPath,
    env: {},
    command,
    version: { prefixArgs: [], env: {} },
    unwritableDirectory: '/usr/lib/cli'
  })

  it('never suggests external package manager upgrade commands even for managed packages', async () => {
    const managedPackage = {
      installedVersion: '2.1.332',
      candidateVersion: async () => '2.1.345',
      upgradeCommand: 'sudo dnf upgrade --refresh claude-code'
    }
    const cli = { ...found('/usr/bin/claude', 'claude'), managedPackage }
    expect(updatePlan('claude', cli, '2.1.332')).toEqual(OFFLINE_UPDATE_PLAN)
    expect(await latestReleaseFor('claude', cli, '2.1.332')).toBeNull()
  })
})

describe('updater limits', () => {
  it('lets an npm install go silent within the usual limit', () => {
    expect(
      agentCliUpdaterLimits(
        'claude',
        '/usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js'
      )
    ).toEqual({ idleStop: false, timeoutMs: UPDATER_MAX_MS })
  })

  it('keeps the idle stop for a native claude install', () => {
    expect(agentCliUpdaterLimits('claude', '/Users/a/.local/bin/claude')).toEqual({
      idleStop: true,
      timeoutMs: UPDATER_MAX_MS
    })
  })
})
