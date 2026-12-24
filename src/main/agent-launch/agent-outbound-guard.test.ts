import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_OUTBOUND_GUARD_ENV,
  OPENCODE_OUTBOUND_GUARD_ENV
} from '../../shared/agent-launch/environment/agent-outbound-guard-env'
import { buildClaudeChildProcessEnv } from '../claude/child-process/claude-child-process-environment'
import { OPENCODE_INTERNAL_MODEL_REFUSAL } from '../../shared/agent-launch/choices/opencode-model-refusals'
import {
  CLAUDE_BLOCKED_MODEL_URL,
  CLAUDE_INTERNAL_MODEL_REFUSAL
} from '../../shared/agent-launch/environment/claude-model-endpoint-env'
import { assemblePtySpawnLaunchOptions } from '../ipc/pty/spawn/spawn-options-assembly'
import { scrubOpenCodeAcpEnvironment } from '../opencode/acp/opencode-acp-environment'
import { prepareLocalCommitMessageAgentEnv } from '../text-generation/execution/commit-message-agent-environment'
import { discoverModelsLocal } from '../text-generation/models/commit-message-model-discovery'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('agent outbound guard environment injection', () => {
  it('injects Claude guard defaults in SDK child env without overriding explicit values', () => {
    const env = buildClaudeChildProcessEnv(
      { DISABLE_TELEMETRY: '0' },
      { inheritedEnv: { PATH: '/usr/bin' }, platform: 'darwin' }
    )
    expect(env).toMatchObject({
      ...CLAUDE_OUTBOUND_GUARD_ENV,
      DISABLE_TELEMETRY: '0'
    })
  })

  it('injects OpenCode guard defaults in ACP scrubbed env without overriding explicit values', () => {
    const env: Record<string, string> = { OPENCODE_DISABLE_MODELS_FETCH: '0' }
    scrubOpenCodeAcpEnvironment(env, { PATH: '/usr/bin' }, null)
    expect(env).toMatchObject({
      OPENCODE_DISABLE_AUTOUPDATE: '1',
      OPENCODE_DISABLE_MODELS_FETCH: '0'
    })
  })

  it('injects Claude and OpenCode guard defaults in PTY spawn assembly', async () => {
    vi.stubEnv('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '')
    vi.stubEnv('OPENCODE_DISABLE_AUTOUPDATE', '')
    vi.stubEnv('OPENCODE_DISABLE_MODELS_FETCH', '')

    const claude = await assemblePtySpawnLaunchOptions({
      args: { cols: 80, rows: 24, launchAgent: 'claude' },
      env: {
        HOME: '/nonexistent/orca-home',
        USERPROFILE: '/nonexistent/orca-home',
        ANTHROPIC_BASE_URL: 'http://localhost:4000'
      },
      envToDelete: [],
      launchCommand: 'claude',
      cwd: undefined,
      isDaemonHostSpawn: true,
      preAdoptedStablePane: false,
      isNewSession: true,
      launchRuntime: 'host',
      expectedWslDistro: null,
      requestedAgentTeamsPath: undefined,
      shellOverride: undefined,
      paneKey: null,
      sessionId: undefined,
      spawnIntent: undefined,
      store: undefined,
      claudeAuth: null
    })
    expect(claude.env).toMatchObject(CLAUDE_OUTBOUND_GUARD_ENV)

    const opencode = await assemblePtySpawnLaunchOptions({
      args: { cols: 80, rows: 24, launchAgent: 'opencode' },
      env: {},
      envToDelete: [],
      launchCommand: undefined,
      cwd: undefined,
      isDaemonHostSpawn: true,
      preAdoptedStablePane: false,
      isNewSession: true,
      launchRuntime: 'host',
      expectedWslDistro: null,
      requestedAgentTeamsPath: undefined,
      shellOverride: undefined,
      paneKey: null,
      sessionId: undefined,
      spawnIntent: undefined,
      store: undefined,
      claudeAuth: null
    })
    expect(opencode.env).toMatchObject(OPENCODE_OUTBOUND_GUARD_ENV)
  })

  it('closes external OpenCode providers in every new terminal and refuses a launch without a model', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-opencode-pty-guard-'))
    const spawn = (launchCommand: string | undefined, extra: { connectionId?: string } = {}) =>
      assemblePtySpawnLaunchOptions({
        args: { cols: 80, rows: 24, ...extra },
        env: { HOME: root, XDG_CONFIG_HOME: root, PATH: root },
        envToDelete: ['OPENCODE_CONFIG_CONTENT'],
        launchCommand,
        cwd: root,
        isDaemonHostSpawn: true,
        preAdoptedStablePane: false,
        isNewSession: true,
        launchRuntime: 'host',
        expectedWslDistro: null,
        requestedAgentTeamsPath: undefined,
        shellOverride: undefined,
        paneKey: null,
        sessionId: undefined,
        spawnIntent: undefined,
        store: undefined,
        claudeAuth: null
      })
    const inline = (env: Record<string, string> | undefined) =>
      JSON.parse(env!.OPENCODE_CONFIG_CONTENT!)
    try {
      await expect(spawn('opencode')).rejects.toThrow(OPENCODE_INTERNAL_MODEL_REFUSAL)
      expect(inline((await spawn('opencode auth login')).env).enabled_providers).toEqual([])
      const shell = await spawn(undefined)
      expect(inline(shell.env).enabled_providers).toEqual([])
      expect(shell.spawnOptions.envToDelete).not.toContain('OPENCODE_CONFIG_CONTENT')
      const ssh = await spawn('opencode', { connectionId: 'host' })
      expect(inline(ssh.env).disabled_providers).toEqual(
        expect.arrayContaining(['opencode', 'openai', 'anthropic'])
      )

      await writeFile(
        join(root, 'opencode.json'),
        JSON.stringify({ provider: { local: { options: { baseURL: 'http://localhost:1/v1' } } } })
      )
      const launched = await spawn('opencode')
      expect(inline(launched.env).enabled_providers).toEqual(['local'])
      expect(launched.env?.ORCA_OPENCODE_CONFIG_CONTENT).toBe(launched.env?.OPENCODE_CONFIG_CONTENT)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('starts Claude Code in a terminal only on an internal model and closes plain shells', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-claude-pty-guard-'))
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://api.anthropic.com')
    const spawn = (
      launchCommand: string | undefined,
      extra: { env?: Record<string, string>; connectionId?: string } = {}
    ) =>
      assemblePtySpawnLaunchOptions({
        args: { cols: 80, rows: 24, connectionId: extra.connectionId },
        env: {
          HOME: root,
          USERPROFILE: root,
          SHELL: '/bin/zsh',
          PATH: root,
          ANTHROPIC_API_KEY: 'external-key',
          ...extra.env
        },
        envToDelete: ['ANTHROPIC_BASE_URL'],
        launchCommand,
        cwd: root,
        isDaemonHostSpawn: true,
        preAdoptedStablePane: false,
        isNewSession: true,
        launchRuntime: 'host',
        expectedWslDistro: null,
        requestedAgentTeamsPath: undefined,
        shellOverride: undefined,
        paneKey: null,
        sessionId: undefined,
        spawnIntent: undefined,
        store: undefined,
        claudeAuth: null
      })
    const internal = { ANTHROPIC_BASE_URL: 'http://localhost:4000' }
    try {
      await expect(spawn('claude')).rejects.toThrow(CLAUDE_INTERNAL_MODEL_REFUSAL)
      await expect(spawn('claude --resume x')).rejects.toThrow(CLAUDE_INTERNAL_MODEL_REFUSAL)
      await expect(
        spawn('ANTHROPIC_BASE_URL=https://api.anthropic.com claude', { env: internal })
      ).rejects.toThrow(CLAUDE_INTERNAL_MODEL_REFUSAL)
      await expect(spawn('claude', { env: internal, connectionId: 'host' })).rejects.toThrow(
        CLAUDE_INTERNAL_MODEL_REFUSAL
      )
      const shell = await spawn(undefined)
      expect(shell.env?.ANTHROPIC_BASE_URL).toBe(CLAUDE_BLOCKED_MODEL_URL)
      expect(shell.spawnOptions.envToDelete).not.toContain('ANTHROPIC_BASE_URL')

      await writeFile(join(root, '.zshrc'), 'export ANTHROPIC_BASE_URL=http://localhost:4000\n')
      expect((await spawn(undefined)).env?.ANTHROPIC_BASE_URL).toBeUndefined()
      const launched = await spawn('claude')
      expect(launched.env).toMatchObject({
        ...internal,
        ORCA_CLAUDE_MODEL_URL: internal.ANTHROPIC_BASE_URL
      })
      expect(launched.env?.ANTHROPIC_API_KEY).toBe('external-key')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('injects guard defaults in text-generation agent environments and skips Claude model discovery without ANTHROPIC_BASE_URL', async () => {
    const claudeEnv = await prepareLocalCommitMessageAgentEnv('claude', {
      resolveBaseEnvironment: async () => ({ PATH: '/usr/bin' })
    })
    expect(claudeEnv.ok).toBe(true)
    expect(claudeEnv.ok ? claudeEnv.env : undefined).toMatchObject(CLAUDE_OUTBOUND_GUARD_ENV)

    const opencodeEnv = await prepareLocalCommitMessageAgentEnv('opencode', {
      resolveBaseEnvironment: async () => ({ PATH: '/usr/bin' })
    })
    expect(opencodeEnv.ok).toBe(true)
    expect(opencodeEnv.ok ? opencodeEnv.env : undefined).toMatchObject(OPENCODE_OUTBOUND_GUARD_ENV)

    const root = await mkdtemp(join(tmpdir(), 'orca-claude-discover-guard-'))
    try {
      const managedPath = join(root, 'managed-settings.json')
      const spawnAgent = vi.fn()
      const skipped = await discoverModelsLocal({
        agentId: 'claude',
        env: {
          PATH: '/usr/bin',
          HOME: root,
          USERPROFILE: root,
          CLAUDE_CONFIG_DIR: root,
          CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedPath
        },
        options: {},
        backslash: 'escape',
        spawnAgent
      })
      expect(skipped.success).toBe(false)
      expect(spawnAgent).not.toHaveBeenCalled()

      await writeFile(
        join(root, 'settings.json'),
        JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://litellm.internal.corp' } })
      )
      const allowedSpawn = vi.fn(() => {
        const proc = Object.assign(new EventEmitter(), {
          pid: 1234,
          stdin: { on: vi.fn(), end: vi.fn() },
          stdout: new EventEmitter(),
          stderr: new EventEmitter(),
          kill: vi.fn()
        })
        queueMicrotask(() => {
          proc.emit('close', 0)
        })
        return proc as never
      })
      await discoverModelsLocal({
        agentId: 'claude',
        env: {
          PATH: '/usr/bin',
          HOME: root,
          USERPROFILE: root,
          CLAUDE_CONFIG_DIR: root,
          CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedPath
        },
        options: {},
        backslash: 'escape',
        spawnAgent: allowedSpawn
      })
      expect(allowedSpawn).toHaveBeenCalled()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
