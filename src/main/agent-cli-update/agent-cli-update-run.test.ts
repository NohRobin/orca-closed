import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  expire,
  findOwnAgentCli,
  invalidateAgentCliReleaseCache,
  latestAgentCliRelease,
  readAgentCliVersion,
  readSplitModelsNeedingCliUpdate,
  refreshModelRequirementsOnDemand,
  runProcess
} = vi.hoisted(() => ({
  expire: vi.fn(),
  findOwnAgentCli: vi.fn(),
  invalidateAgentCliReleaseCache: vi.fn(),
  latestAgentCliRelease: vi.fn(),
  readAgentCliVersion: vi.fn(),
  readSplitModelsNeedingCliUpdate: vi.fn(),
  refreshModelRequirementsOnDemand: vi.fn(),
  runProcess: vi.fn()
}))

vi.mock('@orca/process-host', () => ({
  runProcess,
  spawnProcess: () => ({ pid: 123, once: vi.fn() })
}))
vi.mock('./agent-cli-own-install', () => ({ findOwnAgentCli }))
vi.mock('../agent-launch/preflight/agent-cli-version-probe', () => ({ readAgentCliVersion }))
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-input-stamp', () => ({
  agentModelCatalogInputStamp: async () => 'launcher'
}))
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-store', () => ({
  agentModelCatalogStore: { expireLaunchScopes: expire }
}))
vi.mock('./agent-cli-latest-release', () => ({
  invalidateAgentCliReleaseCache,
  latestAgentCliRelease
}))
vi.mock('./agent-cli-model-requirements', () => ({
  readSplitModelsNeedingCliUpdate,
  refreshModelRequirementsOnDemand
}))

import { checkAgentCliUpdates, runAgentCliUpdate } from './agent-cli-update-service'
import type { AgentCliReleaseSource } from './agent-cli-latest-release'

const cliAt = (program: string, command = 'claude') => ({
  program,
  realPath: program,
  env: {},
  command,
  version: { prefixArgs: [], env: {} }
})

beforeEach(() => {
  vi.resetAllMocks()
  readAgentCliVersion.mockResolvedValue({ version: '1.0.0' })
  latestAgentCliRelease.mockResolvedValue('2.0.0')
  readSplitModelsNeedingCliUpdate.mockResolvedValue({ reachable: [], channelLagged: [] })
  refreshModelRequirementsOnDemand.mockResolvedValue({ list: { models: [] }, changed: false })
})

describe('runAgentCliUpdate in closed-network builds', () => {
  it('never executes internet self-updaters for Claude Code or OpenCode', async () => {
    for (const agent of ['claude', 'opencode', 'opencode2'] as const) {
      findOwnAgentCli.mockResolvedValueOnce(cliAt(`/usr/local/bin/${agent}`, agent))
      const result = await runAgentCliUpdate(agent, {})
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.output).toContain('company-distributed installer')
        expect(result.output).not.toMatch(/winget|brew|curl|irm|npm install/i)
      }
    }
    expect(runProcess).not.toHaveBeenCalled()
  })

  it('reports non-runnable company-installer guidance when a newer release is returned', async () => {
    findOwnAgentCli.mockResolvedValue(cliAt('/usr/local/bin/claude', 'claude'))
    const checked = await checkAgentCliUpdates({}, ['claude'])
    expect(checked.updates).toHaveLength(1)
    expect(checked.updates[0]).toMatchObject({
      agent: 'claude',
      runnable: false,
      message: expect.stringContaining('company-distributed installer')
    })
  })
})

describe('checkAgentCliUpdates', () => {
  const install = (program: string, version: string, command = 'claude') => {
    findOwnAgentCli.mockResolvedValue(cliAt(program, command))
    readAgentCliVersion.mockResolvedValue({ version })
  }

  it('compares npm Claude with npm and the native one with its own release', async () => {
    latestAgentCliRelease.mockImplementation(async (source: AgentCliReleaseSource) =>
      source.kind === 'claude-npm' ? '2.1.337' : '2.1.339'
    )
    install('/nvm/lib/node_modules/@anthropic-ai/claude-code/bin/claude.exe', '2.1.337')
    expect(await checkAgentCliUpdates({}, ['claude'])).toEqual({ updates: [], current: ['claude'] })

    install('/native/claude/versions/2.1.337', '2.1.337')
    expect(await checkAgentCliUpdates({}, ['claude'])).toMatchObject({
      updates: [{ agent: 'claude', installedVersion: '2.1.337', latestVersion: '2.1.339' }],
      current: []
    })
  })

  it('invalidates the release cache only when the refreshed model list changed', async () => {
    install('/refresh/bin/opencode', '2.0.0', 'opencode')
    await checkAgentCliUpdates({}, ['opencode'], { refreshModelList: true })
    expect(invalidateAgentCliReleaseCache).not.toHaveBeenCalled()

    refreshModelRequirementsOnDemand.mockResolvedValue({ list: { models: [] }, changed: true })
    await checkAgentCliUpdates({}, ['opencode'], { refreshModelList: true })
    expect(invalidateAgentCliReleaseCache).toHaveBeenCalledTimes(1)
  })

  it('names models the channel lags behind, without a command to switch it', async () => {
    const opus = { id: 'claude-opus-5-5', name: 'Opus 5.5', minVersion: '2.1.280' }
    readSplitModelsNeedingCliUpdate.mockResolvedValue({ reachable: [], channelLagged: [opus] })
    latestAgentCliRelease.mockResolvedValue('2.1.275')
    install('/opt/homebrew/Caskroom/claude-code/2.1.275/claude', '2.1.275')
    expect(await checkAgentCliUpdates({}, ['claude'])).toEqual({
      updates: [],
      current: ['claude'],
      channelLags: [
        {
          agent: 'claude',
          installedVersion: '2.1.275',
          channelLatestVersion: '2.1.275',
          models: [opus]
        }
      ]
    })
  })
})
