import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelConnectionAgent } from '../../shared/model-connection/model-connection-check'
import { checkModelConnection } from './model-connection-check'
import { startMockModelServer, type MockModelServer } from './mock-model-server.test-fixture'

const KEY = 'test-key-never-shown'

/** Only when asked for: the unit runner blocks real agent CLIs otherwise. */
function installedCli(name: string): string | null {
  if (!process.env.ORCA_REAL_MODEL_CHECK_CLI_TEST) {
    return null
  }
  const names = process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name]
  return (
    (process.env.PATH ?? '')
      .split(delimiter)
      .flatMap((dir) => names.map((file) => join(dir, file)))
      .find(existsSync) ?? null
  )
}

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup()
  }
})

/** A home of its own, so nothing here reads or writes the developer's settings. */
async function isolatedEnv(cli: string | null, extra: Record<string, string> = {}) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'orca-check-home-')))
  cleanups.push(() => rm(home, { recursive: true, force: true, maxRetries: 5 }))
  const env: NodeJS.ProcessEnv = {
    PATH: [
      ...(cli ? [dirname(cli)] : []),
      dirname(process.execPath),
      ...(process.platform === 'win32' ? [process.env.PATH ?? ''] : ['/usr/bin', '/bin'])
    ].join(delimiter),
    ...(process.platform === 'win32'
      ? { SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT }
      : {}),
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_DATA_HOME: join(home, 'data'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_MODELS_FETCH: '1',
    ...extra
  }
  return { home, env }
}

async function configure(agent: ModelConnectionAgent, home: string, url: string): Promise<void> {
  const [folder, file, config] =
    agent === 'claude'
      ? ([
          join(home, '.claude'),
          'settings.json',
          {
            model: 'company-main',
            env: { ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: KEY },
            permissions: { allow: ['Read', 'Read(//**)'], additionalDirectories: ['/'] }
          }
        ] as const)
      : ([
          join(home, 'config', 'opencode'),
          'opencode.json',
          {
            model: 'internal-litellm/company-main',
            permission: 'allow',
            provider: {
              'internal-litellm': {
                npm: '@ai-sdk/openai-compatible',
                options: { baseURL: `${url}/v1`, apiKey: KEY },
                models: { 'company-main': { name: 'Company' } }
              }
            }
          }
        ] as const)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, file), JSON.stringify(config))
}

async function mock(...args: Parameters<typeof startMockModelServer>): Promise<MockModelServer> {
  const server = await startMockModelServer(args[0], { key: KEY, ...args[1] })
  cleanups.push(server.close)
  return server
}

const never = (): AbortSignal => new AbortController().signal

describe('before any CLI runs', () => {
  it.each(['claude', 'opencode'] as const)('names a missing %s CLI', async (agent) => {
    const { env } = await isolatedEnv(null)
    const commandOverride = 'orca-no-such-cli'
    expect(await checkModelConnection({ agent, env, commandOverride, signal: never() })).toEqual({
      status: 'failed',
      step: 'address',
      problem: 'cliMissing'
    })
  })

  // Node stands in for the CLI: reaching it would fail with another problem.
  const commandOverride = JSON.stringify(process.execPath)
  it.each([
    ['claude', undefined, 'addressMissing'],
    ['claude', 'https://api.anthropic.com', 'addressBlocked'],
    ['claude', 'http://127.0.0.1:1', 'connectionFailed'],
    ['opencode', undefined, 'addressMissing'],
    ['opencode', 'https://8.8.8.8', 'addressBlocked'],
    ['opencode', 'http://127.0.0.1:1', 'connectionFailed']
  ] as const)('%s with address %s stops at %s', async (agent, url, problem) => {
    const { env, home } = await isolatedEnv(null)
    if (url) {
      await configure(agent, home, url)
    }
    expect(await checkModelConnection({ agent, env, commandOverride, signal: never() })).toEqual({
      status: 'failed',
      step: 'address',
      problem
    })
  })
})

describe.each(['claude', 'opencode'] as const)('the real %s CLI', (agent) => {
  const cli = installedCli(agent)
  const run = it.skipIf(!cli)

  async function check(
    server: MockModelServer,
    options: { signal?: AbortSignal; stepTimeoutMs?: number } = {}
  ) {
    const { env, home } = await isolatedEnv(cli)
    await configure(agent, home, server.url)
    const steps: string[] = []
    const result = await checkModelConnection({
      agent,
      env,
      commandOverride: JSON.stringify(cli),
      signal: options.signal ?? never(),
      stepTimeoutMs: options.stepTimeoutMs ?? 25_000,
      onStep: (step) => steps.push(step)
    })
    return { result, steps, home }
  }

  run(
    'passes every step and leaves no conversation behind',
    async () => {
      const logs = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'log')]
      const before = await readdir(tmpdir())
      const server = await mock('ok')
      const { result, steps, home } = await check(server)
      expect(result).toEqual({ status: 'passed' })
      expect(steps).toEqual(['address', 'answer', 'tool'])
      expect(server.requests.length).toBeGreaterThan(0)
      expect(server.requests.every(({ keyed }) => keyed)).toBe(true)
      expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(KEY)
      const left = (await readdir(tmpdir())).filter(
        (name) => name.startsWith('orca-model-check-') && !before.includes(name)
      )
      expect(left).toEqual([])
      if (agent === 'claude') {
        expect(await readdir(join(home, '.claude'))).toEqual(['settings.json'])
      } else {
        const listed = execFileSync(cli!, ['session', 'list', '--standalone'], {
          env: (await isolatedEnv(cli, homeFolders(home))).env,
          encoding: 'utf8'
        })
        expect(listed).not.toMatch(/ses_/)
      }
    },
    60_000
  )

  run.each([
    ['auth', 'answer', 'authFailed'],
    ['model', 'answer', 'modelName'],
    ['english', 'answer', 'answerNotKorean'],
    ['tool-as-text', 'tool', 'toolFormat'],
    ['tool-bad-arguments', 'tool', 'toolFormat']
  ] as const)(
    'server mode %s fails at %s as %s',
    async (mode, step, problem) => {
      const { result } = await check(await mock(mode))
      expect(result).toEqual({ status: 'failed', step, problem })
    },
    60_000
  )

  run(
    'names a server that refuses tool calls',
    async () => {
      const { result } = await check(await mock('tool-refused'))
      expect(result).toMatchObject({ status: 'failed', problem: 'toolFormat' })
    },
    60_000
  )

  run(
    'times out and cancels without waiting for the server',
    async () => {
      const { result } = await check(await mock('hang'), { stepTimeoutMs: 4_000 })
      expect(result).toEqual({ status: 'failed', step: 'answer', problem: 'timedOut' })
      const server = await mock('hang')
      const cancel = new AbortController()
      const canceled = check(server, { signal: cancel.signal })
      await vi.waitFor(() => expect(server.requests.length).toBeGreaterThan(0), 20_000)
      cancel.abort()
      expect((await canceled).result).toEqual({ status: 'canceled' })
    },
    60_000
  )

  run(
    'cannot read a file outside its folder even when the user allows every read',
    async () => {
      const outside = await mkdtemp(join(await realpath(tmpdir()), 'orca-check-outside-'))
      cleanups.push(() => rm(outside, { recursive: true, force: true }))
      await writeFile(join(outside, 'private.txt'), 'OUTSIDE-CONTENT')
      const server = await mock('ok', { readInstead: join(outside, 'private.txt') })
      const { result } = await check(server)
      expect(result).toEqual({ status: 'failed', step: 'tool', problem: 'toolFormat' })
      expect(server.received('OUTSIDE-CONTENT')).toBe(false)
    },
    60_000
  )
})

function homeFolders(home: string): Record<string, string> {
  return {
    HOME: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_DATA_HOME: join(home, 'data'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache')
  }
}
