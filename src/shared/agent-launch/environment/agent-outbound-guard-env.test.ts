import { describe, expect, it } from 'vitest'
import {
  applyAgentOutboundGuardEnv,
  CLAUDE_OUTBOUND_GUARD_ENV,
  hasAnthropicBaseUrl,
  OPENCODE_OUTBOUND_GUARD_ENV,
  withClaudeOutboundGuardEnv,
  withOpenCodeOutboundGuardEnv
} from './agent-outbound-guard-env'

describe('agent-outbound-guard-env', () => {
  it('injects Claude outbound guard defaults when unset or empty and preserves explicit overrides', () => {
    expect(withClaudeOutboundGuardEnv({ PATH: '/usr/bin' }, { platform: 'darwin' })).toEqual({
      PATH: '/usr/bin',
      ...CLAUDE_OUTBOUND_GUARD_ENV
    })

    expect(
      withClaudeOutboundGuardEnv(
        {
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '',
          DISABLE_TELEMETRY: '0',
          DISABLE_ERROR_REPORTING: '   '
        },
        { platform: 'linux' }
      )
    ).toEqual({
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_TELEMETRY: '0',
      DISABLE_ERROR_REPORTING: '1',
      DISABLE_AUTOUPDATER: '1'
    })
  })

  it('respects explicit inherited overrides and Windows case-insensitive env names', () => {
    const sparse: Record<string, string> = {}
    applyAgentOutboundGuardEnv(sparse, 'claude', {
      inheritedEnv: {
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '0',
        DISABLE_TELEMETRY: ''
      },
      platform: 'darwin'
    })
    expect(sparse).toEqual({
      DISABLE_TELEMETRY: '1',
      DISABLE_ERROR_REPORTING: '1',
      DISABLE_AUTOUPDATER: '1'
    })

    expect(
      withClaudeOutboundGuardEnv(
        { disable_telemetry: '0', disable_autoupdater: '' },
        { platform: 'win32' }
      )
    ).toEqual({
      disable_telemetry: '0',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_ERROR_REPORTING: '1',
      DISABLE_AUTOUPDATER: '1'
    })
  })

  it('injects OpenCode outbound guard defaults for opencode and opencode2', () => {
    expect(withOpenCodeOutboundGuardEnv({ PATH: '/usr/bin' }, { platform: 'darwin' })).toEqual({
      PATH: '/usr/bin',
      ...OPENCODE_OUTBOUND_GUARD_ENV
    })

    const opencode2Env: Record<string, string> = { OPENCODE_DISABLE_MODELS_FETCH: '0' }
    applyAgentOutboundGuardEnv(opencode2Env, 'opencode2', { platform: 'linux' })
    expect(opencode2Env).toEqual({
      OPENCODE_DISABLE_AUTOUPDATE: '1',
      OPENCODE_DISABLE_MODELS_FETCH: '0',
      OPENCODE_DISABLE_FREE_MODELS: '1'
    })

    const unrelated: Record<string, string> = { PATH: '/usr/bin' }
    applyAgentOutboundGuardEnv(unrelated, undefined, { platform: 'darwin' })
    expect(unrelated).toEqual({ PATH: '/usr/bin' })
  })

  it('detects whether ANTHROPIC_BASE_URL is configured', () => {
    expect(hasAnthropicBaseUrl({}, 'darwin')).toBe(false)
    expect(hasAnthropicBaseUrl({ ANTHROPIC_BASE_URL: '' }, 'darwin')).toBe(false)
    expect(hasAnthropicBaseUrl({ ANTHROPIC_BASE_URL: '   ' }, 'darwin')).toBe(false)
    expect(hasAnthropicBaseUrl({ ANTHROPIC_BASE_URL: 'http://127.0.0.1:8000' }, 'darwin')).toBe(
      true
    )
    expect(hasAnthropicBaseUrl({ anthropic_base_url: 'http://127.0.0.1:8000' }, 'win32')).toBe(true)
  })
})
