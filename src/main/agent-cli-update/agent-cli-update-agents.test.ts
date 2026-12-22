import { afterEach, describe, expect, it } from 'vitest'
import { agentCliUpdateDefinition, agentCliUpdaterLimits } from './agent-cli-update-agents'
import { latestReleaseFor, updatePlan } from './agent-cli-update-plan'
import type { OwnAgentCli } from './agent-cli-own-install'
import { UPDATER_MAX_MS } from './agent-cli-updater-process'

const SELF_UPDATE = { runnable: true, args: ['update'] } as const
const claude = agentCliUpdateDefinition('claude')
const STABLE_CASK = '/opt/homebrew/Caskroom/claude-code/2.1.326/claude'
const platform = process.platform

afterEach(() => {
  Object.defineProperty(process, 'platform', { configurable: true, value: platform })
})

describe('claude update plan', () => {
  it.each([
    [
      '/opt/homebrew/Caskroom/claude-code@latest/2.1.330/claude',
      { runnable: false, command: 'brew upgrade --cask claude-code@latest' }
    ],
    // `claude update` only reports whether a Homebrew install is current.
    [STABLE_CASK, { runnable: false, command: 'brew upgrade --cask claude-code' }],
    // A mise shim on PATH resolves into mise's own keg.
    ['/opt/homebrew/Cellar/mise/2026.11.0/bin/mise', SELF_UPDATE],
    [
      'C:\\Users\\a\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe\\claude.exe',
      { runnable: false, command: 'winget upgrade Anthropic.ClaudeCode' }
    ]
  ])('%s', (realPath, plan) => {
    expect(claude.plan('2.1.323', realPath)).toEqual(plan)
  })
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

// An install in the agent's own keg is compared with Homebrew; its own update runs only where it drives brew.
describe('Homebrew-owned installs', () => {
  const BREW = '/home/linuxbrew/.linuxbrew'
  const formula = (name: string) => ({ kind: 'homebrew-formula', formula: name })
  const npm = (name: string) => ({ kind: 'npm', package: name })
  const UPGRADE = { runnable: true, args: ['upgrade'] }

  it.each([
    [
      'opencode',
      'linux',
      '2.5.0',
      `${BREW}/Cellar/opencode/2.5.0/bin/opencode`,
      formula('opencode'),
      UPGRADE
    ],
    // The tap's OpenCode 1 shares the keg name and never moves to Homebrew Core's 2.x.
    [
      'opencode',
      'darwin',
      '1.19.5',
      '/opt/homebrew/Cellar/opencode/1.19.5/bin/opencode',
      npm('opencode-ai'),
      UPGRADE
    ]
  ] as const)('%s on %s, %s at %s', (agent, os, installed, realPath, source, plan) => {
    Object.defineProperty(process, 'platform', { configurable: true, value: os })
    const definition = agentCliUpdateDefinition(agent)
    expect(definition.latest(installed, realPath)).toEqual(source)
    expect(definition.plan(installed, realPath)).toEqual(plan)
  })
})

// Volta runs the package it installed, which neither the CLI's own update nor npm replaces.
describe('Volta-owned installs', () => {
  const VOLTA = 'C:\\Users\\a\\AppData\\Local\\Volta'
  const volta = (pkg: string) => ({ runnable: false, command: `volta install ${pkg}@latest` })

  it.each([
    ['opencode2', '2.4.2', `${VOLTA}\\bin\\opencode2.cmd`, volta('@opencode/cli')],
    ['opencode', '2.4.2', `${VOLTA}\\bin\\opencode.cmd`, volta('@opencode/cli')],
    ['opencode', '1.19.6', `${VOLTA}\\bin\\opencode.cmd`, volta('opencode-ai')],
    [
      'opencode2',
      '2.4.2',
      'C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@opencode\\cli\\bin\\opencode2.exe',
      { runnable: true, args: ['upgrade'] }
    ]
  ] as const)('%s %s at %s', (agent, installed, realPath, plan) => {
    expect(agentCliUpdateDefinition(agent).plan(installed, realPath)).toEqual(plan)
  })
})

// An install this account can't write is explained, not offered; another tool's command still applies.
describe('installs this account cannot write', () => {
  const found = (realPath: string, command = 'cli'): OwnAgentCli => ({
    program: '/usr/bin/cli',
    realPath,
    env: {},
    command,
    version: { prefixArgs: [], env: {} },
    unwritableDirectory: '/usr/lib/cli'
  })
  const EXPLAINED = { runnable: false, message: expect.stringContaining('/usr/lib/cli') }

  it.each([
    ['opencode', '/usr/bin/opencode', EXPLAINED],
    // A Volta-owned copy updates through Volta, wherever its shim lives.
    [
      'opencode',
      '/usr/lib/volta/volta-shim',
      { runnable: false, command: 'volta install opencode-ai@latest' }
    ]
  ] as const)('%s at %s', (agent, realPath, plan) => {
    expect(updatePlan(agent, found(realPath, agent), '1.0.0')).toMatchObject(plan)
  })

  // A system package is compared with, and updated through, its package manager, when it is the CLI's own.
  it('follows the package manager for a system package', async () => {
    const managedPackage = {
      installedVersion: '2.1.332',
      candidateVersion: async () => '2.1.345',
      upgradeCommand: 'sudo dnf upgrade --refresh claude-code'
    }
    const cli = { ...found('/usr/bin/claude', 'claude'), managedPackage }
    expect(updatePlan('claude', cli, '2.1.332')).toEqual({
      runnable: false,
      command: 'sudo dnf upgrade --refresh claude-code'
    })
    expect(await latestReleaseFor('claude', cli, '2.1.332')).toBe('2.1.345')
    // snapd owns every snap's launcher and has its own version.
    const snap = { ...cli, managedPackage: { ...managedPackage, installedVersion: '2.68.3' } }
    expect(updatePlan('claude', snap, '2.1.332')).toMatchObject(EXPLAINED)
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
