import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_OUTBOUND_GUARD_ENV,
  OPENCODE_OUTBOUND_GUARD_ENV
} from '../../shared/agent-launch/environment/agent-outbound-guard-env'
import { buildClaudeChildProcessEnv } from '../claude/child-process/claude-child-process-environment'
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
      env: {},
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

    const spawnAgent = vi.fn()
    const skipped = await discoverModelsLocal({
      agentId: 'claude',
      env: { PATH: '/usr/bin' },
      options: {},
      backslash: 'escape',
      spawnAgent
    })
    expect(skipped.success).toBe(false)
    expect(spawnAgent).not.toHaveBeenCalled()
  })
})
