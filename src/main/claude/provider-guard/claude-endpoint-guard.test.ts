import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { inspect, promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  parseWslGuestConfig,
  type readWslGuestConfig as ReadWslGuestConfig
} from '../../wsl/execution/wsl-guest-config-read'
import { decideClaudeEndpoint, type ClaudeEnvLayer } from './claude-endpoint-policy'
import {
  guardClaudeEndpoint,
  guardWslClaudeEndpoint,
  WSL_CLAUDE_SETTINGS_SCRIPT
} from './claude-endpoint-guard'

const readWslGuestConfig = vi.hoisted(() => vi.fn<typeof ReadWslGuestConfig>())
vi.mock('../../wsl/execution/wsl-guest-config-read', async (original) => ({
  ...(await original<object>()),
  readWslGuestConfig
}))

const INTERNAL = 'http://localhost:4000'
const OTHER_INTERNAL = 'http://10.0.0.7:4000'
const EXTERNAL = 'https://api.anthropic.com'

const launch = (env: Record<string, string>): ClaudeEnvLayer => ({ source: 'launch', env })
const file = (env: Record<string, string>): ClaudeEnvLayer => ({ source: 'file', env })
const url = (value: string) => ({ ANTHROPIC_BASE_URL: value })
const decide = (...layers: ClaudeEnvLayer[]) =>
  decideClaudeEndpoint(layers, {
    platform: 'linux',
    resolveHost: async () => {
      throw new Error('offline')
    }
  })

describe('decideClaudeEndpoint', () => {
  it('refuses a missing or external address, whatever credentials exist', async () => {
    const signedIn = { ANTHROPIC_API_KEY: 'k', CLAUDE_CODE_OAUTH_TOKEN: 't' }
    expect(await decide(launch(signedIn))).toBeNull()
    expect(await decide(launch({ ...signedIn, ...url(EXTERNAL) }))).toBeNull()
    expect(await decide(launch({ ...signedIn, ...url('https://llm.example.com') }))).toBeNull()
  })

  it('refuses when any settings file or shell profile names an external or empty address', async () => {
    expect(await decide(launch(url(INTERNAL)), file(url(EXTERNAL)))).toBeNull()
    expect(await decide(launch(url(INTERNAL)), file(url('')))).toBeNull()
    expect(await decide(file(url(EXTERNAL)), file(url(INTERNAL)))).toBeNull()
    expect(
      await decide(launch(url(INTERNAL)), { source: 'startup', env: url(EXTERNAL) })
    ).toBeNull()
  })

  it('replaces the launch address with the one Claude will end up using', async () => {
    const signedIn = { ANTHROPIC_AUTH_TOKEN: 'sk-litellm' }
    expect(await decide(launch({ ...signedIn, ...url(EXTERNAL) }), file(url(INTERNAL)))).toEqual(
      url(INTERNAL)
    )
    expect(
      await decide(launch({ ...signedIn, ...url(INTERNAL) }), file(url(OTHER_INTERNAL)))
    ).toEqual(url(OTHER_INTERNAL))
  })

  it('adds a stand-in token only where it cannot displace a real key', async () => {
    const token = async (...layers: ClaudeEnvLayer[]) =>
      (await decide(launch(url(INTERNAL)), ...layers))?.ANTHROPIC_AUTH_TOKEN
    expect(await token()).toBe('orca-internal-model')
    // Claude replaces it once it reads the file, but looks its account up before that.
    expect(await token(file({ ANTHROPIC_AUTH_TOKEN: 'k' }))).toBe('orca-internal-model')
    expect(await token(launch({ ANTHROPIC_AUTH_TOKEN: 'k' }))).toBeUndefined()
    expect(await token(file({ ANTHROPIC_API_KEY: 'k' }))).toBeUndefined()
    expect(await token({ ...file({}), signsIn: true })).toBeUndefined()
    expect(
      await token(file({ ANTHROPIC_CUSTOM_HEADERS: 'Authorization: Bearer k' }))
    ).toBeUndefined()
  })

  it('refuses a cloud provider unless its own address is internal and needs no cloud sign-in', async () => {
    const base = launch(url(INTERNAL))
    for (const name of [
      'BEDROCK',
      'VERTEX',
      'FOUNDRY',
      'MANTLE',
      'ANTHROPIC_AWS',
      'ANTHROPIC_GOOGLE_CLOUD'
    ]) {
      expect(await decide(base, file({ [`CLAUDE_CODE_USE_${name}`]: '1' }))).toBeNull()
      expect(await decide(base, file({ [`CLAUDE_CODE_USE_${name}`]: '0' }))).not.toBeNull()
    }
    const gateway = {
      CLAUDE_CODE_USE_BEDROCK: 'true',
      ANTHROPIC_BEDROCK_BASE_URL: `${INTERNAL}/bedrock`
    }
    expect(await decide(base, file(gateway))).toBeNull()
    expect(
      await decide(base, file({ ...gateway, CLAUDE_CODE_SKIP_BEDROCK_AUTH: '1' }))
    ).not.toBeNull()
  })

  it('refuses external telemetry and settings that reopen side requests', async () => {
    const base = launch(url(INTERNAL))
    expect(
      await decide(
        base,
        file({
          CLAUDE_CODE_ENABLE_TELEMETRY: '1',
          OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'https://otel.example.com'
        })
      )
    ).toBeNull()
    expect(await decide(base, file({ CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '' }))).toBeNull()
  })

  it('trusts vouched hosts from the environment, never from a settings file', async () => {
    const vouched = { ORCA_INTERNAL_MODEL_HOSTS: 'llm.example.com' }
    const address = url('https://llm.example.com')
    expect(await decide(launch({ ...vouched, ...address }))).not.toBeNull()
    expect(await decide(launch(address), file(vouched))).toBeNull()
  })
})

describe('settings discovery', () => {
  let root: string
  let env: Record<string, string>
  const project = () => join(root, 'project')
  const write = async (path: string, value: unknown) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, typeof value === 'string' ? value : JSON.stringify(value))
  }
  const guard = (args: string[] = []) => guardClaudeEndpoint({ env, cwd: project(), args })

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'claude guard ')))
    env = {
      HOME: join(root, 'home'),
      USERPROFILE: join(root, 'home'),
      CLAUDE_CODE_MANAGED_SETTINGS_PATH: join(root, 'managed'),
      ...url(INTERNAL)
    }
    await mkdir(project(), { recursive: true })
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  it('reads every file Claude Code merges', async () => {
    const files = [
      join(root, 'home', '.claude.json'),
      join(root, 'home', '.claude', 'settings.json'),
      join(project(), '.claude', 'settings.json'),
      join(project(), '.claude', 'settings.local.json'),
      join(root, 'managed', 'managed-settings.json'),
      join(root, 'managed', 'managed-settings.d', '10-model.json')
    ]
    expect(await guard()).toMatchObject(url(INTERNAL))
    for (const path of files) {
      await write(path, { env: url(EXTERNAL) })
      expect(await guard(), path).toBeNull()
      await rm(path)
    }
    expect(await guard(['--settings', JSON.stringify({ env: url(EXTERNAL) })])).toBeNull()
    await write(join(project(), 'extra.json'), { env: url(EXTERNAL) })
    expect(await guard(['--settings=extra.json'])).toBeNull()
  })

  it("reads the main checkout's local settings inside a git worktree", async () => {
    await write(join(project(), '.git'), `gitdir: ${join(root, 'main', '.git', 'worktrees', 'p')}`)
    await write(join(root, 'main', '.claude', 'settings.local.json'), { env: url(EXTERNAL) })
    expect(await guard()).toBeNull()
  })

  it('refuses settings it cannot parse and counts numeric switches', async () => {
    const settings = join(root, 'home', '.claude', 'settings.json')
    await write(settings, '{ "env": ')
    expect(await guard()).toBeNull()
    await write(settings, { env: { CLAUDE_CODE_USE_VERTEX: 1 } })
    expect(await guard()).toBeNull()
  })

  it.skipIf(process.platform === 'win32')(
    'reads the same files from inside a WSL guest, in the same order',
    async () => {
      const home = join(root, 'home')
      const files = [
        join(home, '.claude.json'),
        join(home, '.claude', 'settings.json'),
        join(project(), '.claude', 'settings.json'),
        join(root, 'main', '.claude', 'settings.local.json'),
        join(project(), '.claude', 'settings.local.json')
      ]
      for (const path of files) {
        await write(path, {})
      }
      await write(
        join(project(), '.git'),
        `gitdir: ${join(root, 'main', '.git', 'worktrees', 'p')}`
      )
      const { stdout } = await promisify(execFile)('/bin/sh', ['-c', WSL_CLAUDE_SETTINGS_SCRIPT], {
        cwd: project(),
        env: { PATH: '/usr/bin:/bin', HOME: home }
      })
      const read = parseWslGuestConfig(stdout).files.map(({ path }) => path)
      expect([...new Set(read)].filter((path) => path.startsWith(root))).toEqual(files)
    }
  )
})

describe('settings that do not parse', () => {
  let folder: string
  beforeEach(async () => {
    folder = await realpath(await mkdtemp(join(tmpdir(), 'orca-broken-settings-')))
    await mkdir(join(folder, '.claude'))
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(folder, { recursive: true, force: true })
  })

  it.each([
    ['an unquoted key', '{"env":{"ANTHROPIC_AUTH_TOKEN":sk-fake-secret}}'],
    ['a missing comma', '{"env":{"ANTHROPIC_AUTH_TOKEN":"sk-fake-secret""X":"1"}}']
  ])('refuses %s without logging any of the text', async (_name, broken) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const env = { HOME: folder, USERPROFILE: folder, CLAUDE_CONFIG_DIR: join(folder, '.claude') }
    expect(await guardClaudeEndpoint({ env, cwd: folder, args: ['--settings', broken] })).toBeNull()

    await writeFile(join(folder, '.claude', 'settings.json'), broken)
    expect(await guardClaudeEndpoint({ env, cwd: folder })).toBeNull()

    readWslGuestConfig.mockResolvedValueOnce({ env: {}, files: [{ path: 's', text: broken }] })
    expect(await guardWslClaudeEndpoint({ env: {}, distro: 'Ubuntu', cwd: '/' })).toBeNull()

    expect(warn).toHaveBeenCalledTimes(3)
    const logged = inspect(warn.mock.calls, { depth: null })
    expect(logged).toContain('invalid JSON')
    expect(logged).not.toMatch(/sk-|secret/)
  })
})
