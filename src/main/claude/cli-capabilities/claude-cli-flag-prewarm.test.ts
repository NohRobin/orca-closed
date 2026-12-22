import { expect, it, vi } from 'vitest'
import { CLAUDE_OUTBOUND_GUARD_ENV } from '../../../shared/agent-launch/environment/agent-outbound-guard-env'
import { prewarmClaudeCliFlags } from './claude-cli-flag-prewarm'

const emptyStore = {
  listVisibleSessionIds: () => [],
  getRecord: () => null
}

it('skips Claude CLI flag prewarm when ANTHROPIC_BASE_URL is unset or blank', async () => {
  const prewarm = vi.fn()

  const envCases: Record<string, string>[] = [
    { PATH: '/usr/bin' },
    { PATH: '/usr/bin', ANTHROPIC_BASE_URL: '' }
  ]
  for (const inheritedEnv of envCases) {
    await prewarmClaudeCliFlags({
      cliFlags: { prewarm },
      store: emptyStore,
      resolveCommand: () => ({ command: '/usr/bin/claude', prefixArgs: [] }),
      resolveInheritedEnv: async () => inheritedEnv
    })
  }

  expect(prewarm).not.toHaveBeenCalled()
})

it('runs Claude CLI flag prewarm with outbound guard defaults when ANTHROPIC_BASE_URL is set', async () => {
  const prewarm = vi.fn()

  await prewarmClaudeCliFlags({
    cliFlags: { prewarm },
    store: emptyStore,
    resolveCommand: () => ({ command: '/usr/bin/claude', prefixArgs: [] }),
    resolveInheritedEnv: async () => ({ PATH: '/usr/bin' }),
    resolveEnv: () => ({ ANTHROPIC_BASE_URL: 'http://127.0.0.1:8000' })
  })

  expect(prewarm).toHaveBeenCalledTimes(1)
  expect(prewarm.mock.calls[0]?.[0]?.env).toMatchObject({
    ...CLAUDE_OUTBOUND_GUARD_ENV,
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:8000'
  })
})
