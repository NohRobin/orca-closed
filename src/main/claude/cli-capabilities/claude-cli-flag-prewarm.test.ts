import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { CLAUDE_OUTBOUND_GUARD_ENV } from '../../../shared/agent-launch/environment/agent-outbound-guard-env'
import { prewarmClaudeCliFlags } from './claude-cli-flag-prewarm'

const emptyStore = {
  listVisibleSessionIds: () => [],
  getRecord: () => null
}

it('skips Claude CLI flag prewarm when ANTHROPIC_BASE_URL is unset or blank in env and settings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-claude-prewarm-skip-'))
  try {
    const prewarm = vi.fn()
    const managedPath = join(root, 'managed-settings.json')

    const envCases: Record<string, string>[] = [
      {
        PATH: '/usr/bin',
        HOME: root,
        USERPROFILE: root,
        CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedPath
      },
      {
        PATH: '/usr/bin',
        HOME: root,
        USERPROFILE: root,
        CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedPath,
        ANTHROPIC_BASE_URL: ''
      }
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
  } finally {
    await rm(root, { recursive: true, force: true })
  }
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

it('runs Claude CLI flag prewarm when ANTHROPIC_BASE_URL is configured only in settings.json', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-claude-prewarm-settings-'))
  try {
    const claudeDir = join(root, '.claude')
    await mkdir(claudeDir, { recursive: true })
    await writeFile(
      join(claudeDir, 'settings.json'),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://litellm.internal.corp' } })
    )
    const prewarm = vi.fn()

    await prewarmClaudeCliFlags({
      cliFlags: { prewarm },
      store: emptyStore,
      resolveCommand: () => ({ command: '/usr/bin/claude', prefixArgs: [] }),
      resolveInheritedEnv: async () => ({
        PATH: '/usr/bin',
        HOME: root,
        USERPROFILE: root,
        CLAUDE_CODE_MANAGED_SETTINGS_PATH: join(root, 'managed-settings.json')
      })
    })

    expect(prewarm).toHaveBeenCalledTimes(1)
    expect(prewarm.mock.calls[0]?.[0]?.env).toMatchObject(CLAUDE_OUTBOUND_GUARD_ENV)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
