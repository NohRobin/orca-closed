import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { setAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { changeBotToolEntries } from '../../../bots/bot-tools-file'
import { mcpHostListFolder } from '../../../mcp-servers/mcp-host-list-folder'
import { assemblePtySpawnLaunchOptions } from './spawn-options-assembly'

let root = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-opencode-mcp-'))
  setAppEnvironment({
    getPath: () => root,
    getAppPath: () => root,
    getVersion: () => '0.0.0',
    isPackaged: () => true,
    getCliLauncherPath: () => join(root, 'orca'),
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
})

afterEach(() => rm(root, { recursive: true, force: true }))

// Shell wrappers replace OPENCODE_CONFIG_CONTENT with this copy, so a server missing here never reaches the agent.
it('keeps the MCP servers in the guarded OpenCode config that shells restore', async () => {
  await writeFile(
    join(root, 'opencode.json'),
    JSON.stringify({ provider: { local: { options: { baseURL: 'http://localhost:1/v1' } } } })
  )
  await changeBotToolEntries(mcpHostListFolder(), () => [
    {
      server: { name: 'notes', url: 'http://127.0.0.1:9/mcp' },
      extras: { id: 'id-notes-001' }
    }
  ])

  const { env } = await assemblePtySpawnLaunchOptions({
    args: { cols: 80, rows: 24, launchAgent: 'opencode' },
    env: { HOME: root, USERPROFILE: root, XDG_CONFIG_HOME: root },
    envToDelete: [],
    launchCommand: 'opencode',
    cwd: root,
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

  const restored = JSON.parse(env?.ORCA_OPENCODE_CONFIG_CONTENT ?? '{}')
  expect(restored.enabled_providers).toEqual(['local'])
  expect(JSON.stringify(restored.mcp)).toContain('http://127.0.0.1:9/mcp')
})
