import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  REAL_CODEX_CMD,
  REAL_VOLTA_CMD
} from '../../packages/process-host/src/__fixtures__/windows-cmd-shim-bodies'

const { resolveCliCommandAsync } = vi.hoisted(() => ({ resolveCliCommandAsync: vi.fn() }))

vi.mock('../../shared/shell/command-resolution/node-cli-command-async-resolution', () => ({
  resolveCliCommandAsync
}))
vi.mock('../runtime/agent-session/launch/structured-agent-launch-support', () => ({
  resolveHostStructuredAgentLaunchEnvironment: async () => ({ PATH: '' })
}))
vi.mock('../orca-profiles/profile-storage-paths', () => ({
  getProfileUserDataPath: () => join(tmpdir(), 'orca-profile')
}))
vi.mock('../acp/launch/acp-launch-registry', () => ({ acpLaunchSpecFor: () => null }))
// The host's package managers are not part of these cases.
vi.mock('./agent-cli-system-package', () => ({ systemPackageFor: async () => null }))

import { findOwnAgentCli, unwritableInstallDirectory } from './agent-cli-own-install'
import { agentCliUpdateDefinition } from './agent-cli-update-agents'
import { latestReleaseFor, updatePlan } from './agent-cli-update-plan'

describe('a Windows .cmd on PATH', () => {
  let dir: string
  beforeAll(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'agent-cli-own-install-')))
    // npm's cmd-shim output for Claude Code's native bin/claude.exe.
    await writeFile(
      join(dir, 'claude.cmd'),
      '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n' +
        '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n'
    )
    await writeFile(join(dir, 'codex.cmd'), REAL_CODEX_CMD)
    await writeFile(
      join(dir, 'wrapper.cmd'),
      '@set CLAUDE_CONFIG_DIR=%USERPROFILE%\\.claude-work\r\n@"%USERPROFILE%\\.local\\bin\\claude.exe" %*\r\n'
    )
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it.each([
    ['claude.cmd', /node_modules\\@anthropic-ai\\claude-code\\bin\\claude\.exe$/],
    ['codex.cmd', /node_modules\\@openai\\codex\\bin\\codex\.js$/]
  ])('%s resolves to the package file its shim runs', async (shim, installed) => {
    resolveCliCommandAsync.mockResolvedValue(join(dir, shim))
    const cli = await findOwnAgentCli('claude', {})
    expect(cli?.program).toBe(join(dir, shim))
    expect(cli?.realPath).toMatch(installed)
  })

  // A hand-written wrapper around a native claude.exe updates with it.
  it('keeps a wrapper that is not a package shim', async () => {
    resolveCliCommandAsync.mockResolvedValue(join(dir, 'wrapper.cmd'))
    expect((await findOwnAgentCli('claude', {}))?.realPath).toBe(join(dir, 'wrapper.cmd'))
  })
})

// Volta's shims as volta-core writes them: a .cmd script on Windows, a link to volta-shim elsewhere.
describe('a Volta shim on PATH', () => {
  let dir: string
  beforeAll(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'agent-cli-own-install-volta-')))
    await mkdir(join(dir, 'Volta', 'bin'), { recursive: true })
    await writeFile(join(dir, 'Volta', 'bin', 'codex.cmd'), REAL_VOLTA_CMD)
    await mkdir(join(dir, '.volta', 'bin'), { recursive: true })
    await writeFile(join(dir, '.volta', 'bin', 'volta-shim'), '')
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  async function opencodePlan(shim: string) {
    resolveCliCommandAsync.mockResolvedValue(shim)
    const cli = await findOwnAgentCli('opencode', {})
    return cli && agentCliUpdateDefinition('opencode').plan('2.4.2', cli.realPath)
  }
  const OFFLINE_PLAN = {
    runnable: false,
    command: expect.stringContaining('company-distributed installer'),
    message: expect.stringContaining('company-distributed installer')
  }

  it('a Windows .cmd shim uses offline company-installer guidance instead of Volta', async () => {
    expect(await opencodePlan(join(dir, 'Volta', 'bin', 'codex.cmd'))).toEqual(OFFLINE_PLAN)
  })

  it.skipIf(process.platform === 'win32')(
    'a volta-shim link uses offline company-installer guidance instead of Volta',
    async () => {
      const shim = join(dir, '.volta', 'bin', 'codex')
      await symlink(join(dir, '.volta', 'bin', 'volta-shim'), shim)
      expect(await opencodePlan(shim)).toEqual(OFFLINE_PLAN)
    }
  )
})

// mise links every shim to its own binary; answers are those of mise 2026.12.6.
describe.skipIf(process.platform === 'win32')('a CLI mise installed', () => {
  let dir: string
  let codex: string
  const answer = (file: string, text: string) => writeFile(join(dir, file), text)

  beforeEach(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'agent-cli-own-install-mise-')))
    codex = join(dir, 'installs/npm-openai-codex/0.177.3/node_modules/.bin/codex')
    const npmGlobal = join(dir, 'installs/node/24.24.0/lib/node_modules/@openai/codex/bin/codex.js')
    for (const file of [codex, npmGlobal, join(dir, 'shims/codex'), join(dir, 'bin/mise')]) {
      await mkdir(dirname(file), { recursive: true })
    }
    await writeFile(codex, '')
    await writeFile(npmGlobal, '')
    await writeFile(
      join(dir, 'bin/mise'),
      `#!/bin/sh\n/bin/cat "${dir}/$1.err" >&2 2>/dev/null\n/bin/cat "${dir}/$1.out"\n`,
      { mode: 0o755 }
    )
    await symlink(join(dir, 'bin/mise'), join(dir, 'shims/codex'))
    await answer('which.out', `${codex}\n`)
    await listCodexAs('0.177.3')
    await answer('outdated.out', '{"npm:@openai/codex":{"current":"0.177.3","latest":"0.177.4"}}')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  const listCodexAs = (requested: string) =>
    answer(
      'ls.out',
      JSON.stringify({
        node: [{ version: '24.24.0', install_path: join(dir, 'installs/node/24.24.0') }],
        'npm:@openai/codex': [
          {
            version: '0.177.3',
            requested_version: requested,
            install_path: join(dir, 'installs/npm-openai-codex/0.177.3'),
            active: true
          }
        ]
      })
    )

  async function find(program: string) {
    resolveCliCommandAsync.mockImplementation(async (command: string) =>
      command === 'mise' ? join(dir, 'bin/mise') : program
    )
    const cli = await findOwnAgentCli('opencode', {})
    if (!cli) {
      throw new Error('opencode was not found')
    }
    return cli
  }

  const OFFLINE_PLAN = {
    runnable: false,
    command: expect.stringContaining('company-distributed installer'),
    message: expect.stringContaining('company-distributed installer')
  }

  it.each([
    ['its shim', () => join(dir, 'shims/codex')],
    ['the activated PATH', () => codex]
  ])(
    'never returns mise upgrade commands or external releases, found by %s',
    async (_layout, program) => {
      const cli = await find(program())
      expect(updatePlan('opencode', cli, '0.177.3')).toEqual(OFFLINE_PLAN)
      expect(await latestReleaseFor('opencode', cli, '0.177.3')).toBeNull()
    }
  )

  it('never bumps pins via external mise commands', async () => {
    await listCodexAs('latest')
    expect(updatePlan('opencode', await find(codex), '0.177.3')).toEqual(OFFLINE_PLAN)
  })

  it('never runs self-upgrade even for a package installed into mise Node', async () => {
    const script = join(dir, 'installs/node/24.24.0/lib/node_modules/@openai/codex/bin/codex.js')
    await answer('which.out', `${script}\n`)
    const cli = await find(join(dir, 'shims/codex'))
    expect(cli.realPath).toBe(script)
    expect(updatePlan('opencode', cli, '2.4.2')).toEqual(OFFLINE_PLAN)
  })

  it.each([
    ['current', ''],
    ['unknown', 'mise WARN  Could not check 1 tool for updates: npm:@openai/codex']
  ])('returns null release when offline (%s)', async (_state, stderr) => {
    await answer('outdated.out', '{}')
    await answer('outdated.err', stderr)
    expect(await latestReleaseFor('opencode', await find(codex), '0.177.3')).toBeNull()
  })
})

// A self-updater can't replace a file in a folder this account can't write; Homebrew and Windows are judged elsewhere.
describe('the folder holding an installed CLI', () => {
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'is reported only when this account cannot write to it',
    async () => {
      const dir = await realpath(await mkdtemp(join(tmpdir(), 'agent-cli-own-install-ro-')))
      const bin = join(dir, 'bin')
      await mkdir(bin)
      try {
        expect(await unwritableInstallDirectory(join(bin, 'codex'))).toBeUndefined()
        await chmod(bin, 0o555)
        expect(await unwritableInstallDirectory(join(bin, 'codex'))).toBe(bin)
        // A mise or Volta shim resolves to the manager's own binary, wherever that is installed.
        expect(await unwritableInstallDirectory(join(bin, 'mise'))).toBeUndefined()
        expect(await unwritableInstallDirectory(join(bin, 'codex'), 'win32')).toBeUndefined()
      } finally {
        await chmod(bin, 0o755)
        await rm(dir, { recursive: true, force: true })
      }
    }
  )
})
