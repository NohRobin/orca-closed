import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { agentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { CLAUDE_OUTBOUND_GUARD_ENV } from '../../../shared/agent-launch/environment/agent-outbound-guard-env'
import { AgentModelCatalogListingStoppedError } from '../../native-chat/agent-model-catalog/agent-model-catalog-failures'
import { createAgentModelCatalogFilePersistence } from '../../native-chat/agent-model-catalog/agent-model-catalog-persistence'
import { AgentModelCatalogStore } from '../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { createClaudeModelCatalogProbe, runClaudeListing } from './claude-model-catalog-probe'

it('re-stamps the Claude catalog when the gateway model cache changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-claude-catalog-stamp-'))
  try {
    const executable = join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude')
    await writeFile(executable, '', { mode: 0o755 })
    const accountDir = join(root, 'account')
    const gatewayModels = join(accountDir, 'cache', 'gateway-models.json')
    await mkdir(join(accountDir, 'cache'), { recursive: true })
    await writeFile(join(accountDir, 'settings.json'), '{}')
    const probe = createClaudeModelCatalogProbe({
      resolveInheritedEnv: async () => ({ PATH: root }),
      resolveCommand: () => ({ command: executable, prefixArgs: [] }),
      resolveAuthPolicy: () => ({ account: 'system' })
    })
    const stamp = async () =>
      (
        await probe.resolveLegacy?.(
          agentSessionAccountHome({ accountHomeVariable: 'CLAUDE_CONFIG_DIR' }, accountDir),
          undefined,
          'snapshot'
        )
      )?.inputStamp

    const missing = await stamp()
    const listing = '{"baseUrl":"http://gw","fetchedAt":1,"models":[{"id":"claude-a"}]}'
    await writeFile(gatewayModels, listing)
    const cached = await stamp()
    expect(cached).not.toBe(missing)
    await writeFile(gatewayModels, listing)
    expect(await stamp()).toBe(cached)
    await writeFile(
      gatewayModels,
      '{"baseUrl":"http://gw","fetchedAt":2,"models":[{"id":"claude-a"},{"id":"claude-b"}]}'
    )
    expect(await stamp()).not.toBe(cached)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('rediscovers after editing the Claude --settings file in place and when it is missing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-claude-external-settings-'))
  let persistence: ReturnType<typeof createAgentModelCatalogFilePersistence> | undefined
  try {
    const executable = join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude')
    await writeFile(executable, '', { mode: 0o755 })
    const launchDirectory = join(root, 'workspace')
    await mkdir(launchDirectory)
    const settingsArgument = '{extra settings.json'
    const settings = join(launchDirectory, settingsArgument)
    await writeFile(settings, '{"model":"first"}')
    const probe = createClaudeModelCatalogProbe({
      resolveInheritedEnv: async () => ({ PATH: root }),
      resolveCommand: () => ({ command: executable, prefixArgs: [] }),
      resolveLaunchArgs: () => [`--settings=${settingsArgument}`],
      resolveAuthPolicy: () => ({ account: 'system' })
    })
    const home = agentSessionAccountHome({ accountHomeVariable: 'CLAUDE_CONFIG_DIR' }, root)
    let probeCount = 0
    const restart = async () => {
      await persistence?.close()
      persistence = createAgentModelCatalogFilePersistence(root)
      const store = new AgentModelCatalogStore()
      await store.attachPersistence(persistence)
      const resolved = await probe.resolve!(home, root, 'snapshot', undefined, launchDirectory)
      store.observeInputs('catalog', resolved.inputStamp)
      if (store.probeDue('catalog')) {
        await store.refresh('catalog', 'claude', async () => {
          probeCount += 1
          return {
            models: [{ id: 'fixture', label: 'Fixture', isDefault: true, efforts: [] }],
            complete: true,
            origin: 'probe'
          }
        })
      }
      await store.flushPersistence()
      return { stamp: resolved.inputStamp, identity: resolved.identity }
    }

    const saved = await restart()
    expect(await restart()).toEqual(saved)
    const beforeEdit = probeCount

    await writeFile(settings, '{"model":"second model"}')
    const edited = await restart()
    expect(edited.identity).toEqual(saved.identity)
    expect(probeCount - beforeEdit, 'same-path edit must launch a discovery probe').toBe(1)
    expect(edited.stamp).toBeUndefined()
    expect(await restart()).toEqual(edited)

    await rm(settings)
    expect((await restart()).stamp).toBeUndefined()
    expect((await restart()).stamp).toBeUndefined()
    expect(probeCount).toBe(6)
  } finally {
    await persistence?.close()
    await rm(root, { recursive: true, force: true })
  }
})

it('skips Claude model and command catalog probes when ANTHROPIC_BASE_URL is unset or empty', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-claude-airgap-probe-'))
  try {
    const executable = join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude')
    await writeFile(executable, '', { mode: 0o755 })
    const runListing = vi.fn(async () => '')
    const home = agentSessionAccountHome({ accountHomeVariable: 'CLAUDE_CONFIG_DIR' }, root)

    const managedPath = join(root, 'managed-settings.json')
    const envCases: Record<string, string>[] = [
      { PATH: root, HOME: root, USERPROFILE: root, CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedPath },
      {
        PATH: root,
        HOME: root,
        USERPROFILE: root,
        CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedPath,
        ANTHROPIC_BASE_URL: '   '
      }
    ]
    for (const inheritedEnv of envCases) {
      const deps = {
        resolveInheritedEnv: async () => inheritedEnv,
        resolveCommand: () => ({ command: executable, prefixArgs: [] }),
        resolveAuthPolicy: () => ({ account: 'system' as const }),
        runListing
      }
      const probe = createClaudeModelCatalogProbe(deps)
      await expect(probe(home, { cwd: root })).rejects.toThrow(AgentModelCatalogListingStoppedError)
      await expect(
        runClaudeListing(deps, {
          accountHomePath: root,
          stdin: '',
          site: 'claude-command-catalog-probe'
        })
      ).rejects.toThrow(AgentModelCatalogListingStoppedError)
    }

    expect(runListing).not.toHaveBeenCalled()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('runs Claude catalog probes when ANTHROPIC_BASE_URL is configured only in settings.json', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-claude-settings-baseurl-probe-'))
  try {
    const executable = join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude')
    await writeFile(executable, '', { mode: 0o755 })
    await writeFile(
      join(root, 'settings.json'),
      JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://litellm.internal.corp' } })
    )
    const modelReply = JSON.stringify({
      type: 'control_response',
      response: {
        request_id: 'orca-model-discovery',
        subtype: 'success',
        response: { models: [{ value: 'internal-model', displayName: 'Internal Model' }] }
      }
    })
    const runListing = vi.fn(async () => `${modelReply}\n`)
    const deps = {
      resolveInheritedEnv: async () => ({
        PATH: root,
        HOME: root,
        USERPROFILE: root,
        CLAUDE_CODE_MANAGED_SETTINGS_PATH: join(root, 'managed-settings.json')
      }),
      resolveCommand: () => ({ command: executable, prefixArgs: [] }),
      resolveAuthPolicy: () => ({ account: 'system' as const }),
      runListing
    }
    const home = agentSessionAccountHome({ accountHomeVariable: 'CLAUDE_CONFIG_DIR' }, root)
    const probe = createClaudeModelCatalogProbe(deps)
    const result = await probe(home, { cwd: root })

    expect(result.models.map((model) => model.id)).toContain('internal-model')
    expect(runListing).toHaveBeenCalledTimes(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('runs Claude catalog probes with outbound guard env when ANTHROPIC_BASE_URL is configured', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-claude-baseurl-probe-'))
  try {
    const executable = join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude')
    await writeFile(executable, '', { mode: 0o755 })
    const capturedEnvs: (NodeJS.ProcessEnv | undefined)[] = []
    const modelReply = JSON.stringify({
      type: 'control_response',
      response: {
        request_id: 'orca-model-discovery',
        subtype: 'success',
        response: { models: [{ value: 'claude-sonnet-4-5', displayName: 'Sonnet 4.5' }] }
      }
    })
    const runListing = vi.fn(async (_launch, options) => {
      capturedEnvs.push(options.inheritedEnv)
      return `${modelReply}\n`
    })
    const deps = {
      resolveInheritedEnv: async () => ({
        PATH: root,
        ANTHROPIC_BASE_URL: 'http://127.0.0.1:8000',
        DISABLE_TELEMETRY: '0'
      }),
      resolveCommand: () => ({ command: executable, prefixArgs: [] }),
      resolveAuthPolicy: () => ({ account: 'system' as const }),
      runListing
    }
    const home = agentSessionAccountHome({ accountHomeVariable: 'CLAUDE_CONFIG_DIR' }, root)
    const probe = createClaudeModelCatalogProbe(deps)
    const result = await probe(home, { cwd: root })

    expect(result.models.map((model) => model.id)).toContain('claude-sonnet-4-5')
    expect(capturedEnvs).toHaveLength(1)
    expect(capturedEnvs[0]).toMatchObject({
      ...CLAUDE_OUTBOUND_GUARD_ENV,
      DISABLE_TELEMETRY: '0',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:8000'
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
