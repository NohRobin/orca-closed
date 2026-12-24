import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { guardOpenCodeProviders } from './opencode-provider-guard'

const provider = (baseURL: string) => ({
  npm: '@ai-sdk/openai-compatible',
  options: { baseURL },
  models: { m: {} }
})

describe('guardOpenCodeProviders', () => {
  let root: string
  let project: string
  const lookups: string[] = []
  const addresses: Record<string, string[]> = {
    'llm.example.test': ['10.20.30.40'],
    'mixed.example.test': ['10.0.0.1', '203.0.113.5'],
    'hosted.example.test': ['203.0.113.9']
  }

  const write = async (path: string, config: unknown): Promise<string> => {
    const file = join(root, path)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, typeof config === 'string' ? config : JSON.stringify(config))
    return file
  }
  const guard = async (env: Record<string, string> = {}) => {
    const result = await guardOpenCodeProviders({
      env: { XDG_CONFIG_HOME: join(root, 'xdg'), ...env },
      directory: project,
      homePath: join(root, 'home'),
      resolveHost: async (host) => {
        lookups.push(host)
        return addresses[host] ?? []
      }
    })
    return { ...result, config: JSON.parse(result.env.OPENCODE_CONFIG_CONTENT) }
  }

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'opencode-guard-')))
    project = join(root, 'project')
    await mkdir(project)
    lookups.length = 0
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  it('allows nothing when the user configured nothing, whatever keys the environment holds', async () => {
    const result = await guard({ OPENAI_API_KEY: 'k', OPENCODE_API_KEY: 'k' })
    expect(result.config).toEqual({ enabled_providers: [] })
    expect(lookups).toEqual([])
  })

  it('keeps only internal providers across global, OPENCODE_CONFIG, project and inline config', async () => {
    await write('xdg/opencode/opencode.json', {
      provider: {
        local: provider('http://127.0.0.1:4000/v1'),
        // No endpoint of its own, so it would call the vendor.
        openai: { options: { apiKey: 'k' } }
      }
    })
    const explicit = await write('explicit.jsonc', {
      provider: { proxy: provider('https://llm.example.test/v1') }
    })
    await write('project/opencode.json', {
      enabled_providers: ['opencode', 'local', 'proxy', 'native', 'inline', 'hosted', 'mixed'],
      provider: {
        hosted: provider('https://hosted.example.test/v1'),
        mixed: provider('https://mixed.example.test/v1')
      }
    })
    await write('project/.opencode/opencode.jsonc', {
      providers: { native: { settings: { baseURL: '{env:GATEWAY}' }, models: { m: {} } } }
    })
    const result = await guard({
      OPENCODE_CONFIG: explicit,
      GATEWAY: 'http://gateway:8080/v1',
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        model: 'inline/m',
        enabled_providers: ['inline', 'opencode', 'local', 'proxy', 'native', 'hosted', 'mixed'],
        policies: [
          { action: 'provider.use', resource: '*', effect: 'allow' },
          { action: 'tool.use', resource: 'web', effect: 'deny' }
        ],
        provider: { inline: provider('http://192.168.0.9/v1') }
      })
    })
    expect(result.allowed.toSorted()).toEqual(['inline', 'local', 'native', 'proxy'])
    expect(result.config.enabled_providers).toEqual(result.allowed)
    expect(result.config.model).toBe('inline/m')
    // 2.x lets the project file outrank this list, so those models go too, bundled ones included.
    expect(result.config.providers).toEqual({
      openai: { models: {} },
      hosted: { models: { m: { disabled: true } } },
      mixed: { models: { m: { disabled: true } } }
    })
    expect(await readFile(result.env.OPENCODE_MODELS_PATH!, 'utf8')).toBe('{}')
    // 2.x would let the provider rule override enabled_providers.
    expect(result.config.policies).toEqual([
      { action: 'tool.use', resource: 'web', effect: 'deny' }
    ])
  })

  it('judges the merged provider, including a model that leaves through its own endpoint', async () => {
    await write('xdg/opencode/opencode.json', {
      provider: {
        moved: provider('http://127.0.0.1:4000/v1'),
        split: provider('http://127.0.0.1:4000/v1')
      }
    })
    await write('project/opencode.json', {
      provider: {
        moved: { options: { baseURL: 'https://hosted.example.test/v1' } },
        split: { models: { far: { provider: { api: 'https://hosted.example.test/v1' } } } }
      }
    })
    expect((await guard()).allowed).toEqual([])
  })

  it('never re-enables a provider the user turned off', async () => {
    await write('xdg/opencode/opencode.json', {
      disabled_providers: ['local'],
      provider: { local: provider('http://localhost:4000/v1') }
    })
    expect((await guard()).allowed).toEqual([])
  })

  it('accepts a public address only when it is vouched for', async () => {
    await write('project/opencode.json', {
      provider: { edge: provider('https://hosted.example.test/v1') }
    })
    expect((await guard()).allowed).toEqual([])
    expect((await guard({ ORCA_INTERNAL_MODEL_HOSTS: '*.example.test' })).allowed).toEqual(['edge'])
    expect((await guard({ ORCA_INTERNAL_MODEL_HOSTS: 'example.test' })).allowed).toEqual([])
  })
})
