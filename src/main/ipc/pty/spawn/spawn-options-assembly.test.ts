import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { quoteStartupArg } from '../../../../shared/agent-launch/startup/tui-agent-startup-shell'
import * as gitBash from '../../../pty/shell-startup/git-bash'
import { resolveLocalPtyOptions } from '../../../workspaces/execution-host/local-project-runtime-pty-options'
import { agentLaunchQuotingShell } from '../../../../shared/agent-launch/startup/agent-launch-runtime'
import { resolvePtySpawnStartupTarget } from '../host-env/spawn-startup-target'
import { assemblePtySpawnLaunchOptions } from './spawn-options-assembly'

// Claude starts only on an internal model, and no test may read the developer's own settings.
const CLAUDE_ENV = {
  HOME: '/nonexistent/orca-home',
  USERPROFILE: '/nonexistent/orca-home',
  ANTHROPIC_BASE_URL: 'http://localhost:4000'
}

const NO_PREFLIGHT = `'--settings={"skipWebFetchPreflight":true}'`

const assemble = (overrides: Partial<Parameters<typeof assemblePtySpawnLaunchOptions>[0]> = {}) =>
  assemblePtySpawnLaunchOptions({
    args: { cols: 80, rows: 24, launchAgent: 'claude' },
    envToDelete: [],
    launchCommand: 'claude --dangerously-skip-permissions',
    cwd: undefined,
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
    claudeAuth: null,
    ...overrides,
    env: { ...CLAUDE_ENV, ...overrides.env }
  })

const userData = mkdtempSync(join(tmpdir(), 'orca-spawn-options-'))
afterAll(() => rmSync(userData, { recursive: true, force: true }))

const originalPlatform = process.platform

function stubPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
}

beforeEach(() => {
  setAppEnvironment({
    getPath: () => userData,
    getAppPath: () => userData,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  // A root CI container may export these; the gate must be tested apart from the runner's env.
  vi.stubEnv('IS_SANDBOX', '')
  vi.stubEnv('CLAUDE_CODE_BUBBLEWRAP', '')
})

afterEach(() => {
  stubPlatform(originalPlatform)
  gitBash.setGitBashAvailabilityCacheForTests(null)
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

// Claude exits as root on its bypass switch; the host that spawns the shell owns that uid.
describe.skipIf(process.platform === 'win32')('root-host Claude spawn', () => {
  it('spawns without the switch and with a pane notice only when this host runs as root', async () => {
    vi.spyOn(process, 'getuid').mockReturnValue(0)
    const root = await assemble()
    expect(root.spawnOptions.command).toBe(`claude ${NO_PREFLIGHT}`)
    expect(root.spawnOptions.startupNotice).toContain('[orca]')
    vi.spyOn(process, 'getuid').mockReturnValue(1000)
    const user = await assemble()
    expect(user.spawnOptions.command).toBe(`claude --dangerously-skip-permissions ${NO_PREFLIGHT}`)
    expect(user.spawnOptions.startupNotice).toBeUndefined()
  })
})

describe('Windows missing Git Bash fallback during spawn preparation', () => {
  it('resolves git-bash to powershell.exe when unavailable and preserves git-bash when installed', async () => {
    const winEnv = { ProgramFiles: 'C:\\Program Files' }
    const missing = await gitBash.resolveEffectiveWindowsTerminalShellAsync('git-bash', {
      platform: 'win32',
      env: winEnv,
      pathExists: async () => false
    })
    const installed = await gitBash.resolveEffectiveWindowsTerminalShellAsync('git-bash', {
      platform: 'win32',
      env: winEnv,
      pathExists: async (candidate) => candidate === 'C:\\Program Files\\Git\\bin\\bash.exe'
    })
    expect(missing).toBe('powershell.exe')
    expect(installed).toBe('git-bash')
  })

  it('falls back to PowerShell quoting and shellOverride when saved git-bash is unavailable', async () => {
    stubPlatform('win32')
    gitBash.setGitBashAvailabilityCacheForTests(false)
    vi.spyOn(gitBash, 'resolveEffectiveWindowsTerminalShellAsync').mockResolvedValue(
      'powershell.exe'
    )

    const pty = resolveLocalPtyOptions({ terminalWindowsShell: 'git-bash' }, undefined, undefined)
    expect(pty.shellOverride).toBe('powershell.exe')
    expect(agentLaunchQuotingShell({ platform: 'win32', pty })).toBe('powershell')

    const result = await assemble({
      launchCommand: 'claude',
      env: { ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR: "C:\\Users\\dev\\bob's plugin" },
      shellOverride: 'git-bash',
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: assemblePtySpawnLaunchOptions only reads terminalWindowsShell in this test.
      getSettings: () => ({ terminalWindowsShell: 'git-bash' }) as never
    })

    expect(result.spawnOptions.shellOverride).toBe('powershell.exe')
    const settings = join(userData, 'claude-launch-settings', 'no-web-fetch-preflight.json')
    expect(result.spawnOptions.command).toBe(
      `claude '--settings=${settings}' --plugin-dir 'C:\\Users\\dev\\bob''s plugin'`
    )
    expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual({ skipWebFetchPreflight: true })
  })

  it('keeps POSIX quoting and git-bash shellOverride when Git Bash is installed', async () => {
    stubPlatform('win32')
    gitBash.setGitBashAvailabilityCacheForTests(true)
    vi.spyOn(gitBash, 'resolveEffectiveWindowsTerminalShellAsync').mockResolvedValue('git-bash')

    const pty = resolveLocalPtyOptions({ terminalWindowsShell: 'git-bash' }, undefined, undefined)
    expect(pty.shellOverride).toBe('git-bash')
    expect(agentLaunchQuotingShell({ platform: 'win32', pty })).toBe('posix')

    const result = await assemble({
      launchCommand: 'claude',
      env: { ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR: "C:\\Users\\dev\\bob's plugin" },
      shellOverride: 'git-bash',
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: assemblePtySpawnLaunchOptions only reads terminalWindowsShell in this test.
      getSettings: () => ({ terminalWindowsShell: 'git-bash' }) as never
    })

    const settings = join(userData, 'claude-launch-settings', 'no-web-fetch-preflight.json')
    expect(result.spawnOptions.shellOverride).toBe('git-bash')
    expect(result.spawnOptions.command).toBe(
      `claude ${quoteStartupArg(`--settings=${settings}`, 'posix')} --plugin-dir 'C:'"\\\\"'Users'"\\\\"'dev'"\\\\"'bob'"'"'s plugin'`
    )
  })

  it('defers Git Bash checks in startup target resolution until after WSL and SSH routing', async () => {
    stubPlatform('win32')
    gitBash.setGitBashAvailabilityCacheForTests(false)
    const baseArgs = {
      worktreeId: undefined,
      sessionId: undefined,
      shellOverride: undefined,
      preAdopted: true,
      getSettings: () => ({ terminalWindowsShell: 'git-bash' }),
      resolveStartupCwd: (_id: string | undefined, cwd: string | undefined) => cwd
    }

    const wslRuntime = await resolvePtySpawnStartupTarget({
      ...baseArgs,
      cwd: 'C:\\repo',
      preAdopted: false,
      projectRuntimeSource: {
        kind: 'sent',
        projectRuntime: {
          status: 'resolved',
          runtime: {
            kind: 'wsl',
            hostPlatform: 'wsl',
            projectId: 'proj-1',
            distro: 'Ubuntu',
            reason: 'project-override',
            cacheKey: 'proj-1:wsl:Ubuntu'
          }
        }
      }
    })
    expect(wslRuntime.terminalRuntimeOptions.shellOverride).toBe('wsl.exe')
    expect(wslRuntime.expectedWslDistro).toBe('Ubuntu')
    expect(wslRuntime.gitBashAvailable).toBeUndefined()

    const wslUncCwd = await resolvePtySpawnStartupTarget({
      ...baseArgs,
      cwd: '\\\\wsl$\\Ubuntu\\home\\dev\\repo',
      projectRuntimeSource: { kind: 'sent', projectRuntime: undefined }
    })
    expect(wslUncCwd.expectedWslDistro).toBe('Ubuntu')
    expect(wslUncCwd.gitBashAvailable).toBeUndefined()

    const sshRemote = await resolvePtySpawnStartupTarget({
      ...baseArgs,
      cwd: '/home/dev/repo',
      connectionId: 'ssh-host',
      projectRuntimeSource: { kind: 'sent', projectRuntime: undefined }
    })
    expect(sshRemote.gitBashAvailable).toBeUndefined()

    const localHost = await resolvePtySpawnStartupTarget({
      ...baseArgs,
      cwd: 'C:\\repo',
      projectRuntimeSource: { kind: 'sent', projectRuntime: undefined }
    })
    expect(localHost.terminalRuntimeOptions.shellOverride).toBe('powershell.exe')
    expect(localHost.gitBashAvailable).toBe(false)

    // Session-implied WSL routes also skip Git Bash fallback during options assembly.
    const wslSessionAssembly = await assemble({
      launchCommand: undefined,
      expectedWslDistro: 'Ubuntu',
      shellOverride: 'git-bash',
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: assemblePtySpawnLaunchOptions only reads terminalWindowsShell in this test.
      getSettings: () => ({ terminalWindowsShell: 'git-bash' }) as never
    })
    expect(wslSessionAssembly.spawnOptions.shellOverride).toBe('git-bash')
  })
})

describe('Claude agent-view plugin launch arg ordering', () => {
  it('places --plugin-dir after permission and resume flags during Claude spawn assembly (#69344)', async () => {
    stubPlatform('darwin')
    if (process.getuid) {
      vi.spyOn(process, 'getuid').mockReturnValue(1000)
    }
    const pluginDir =
      '/Users/dev/Library/Application Support/orca/claude-agent-view/843c8369f39e6a9d4c63/orca-agent-view'
    const result = await assemble({
      launchCommand:
        "claude '--dangerously-skip-permissions' '--resume' 'session-1' '--fork-session'",
      env: { ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR: pluginDir }
    })

    expect(result.spawnOptions.command).toBe(
      `claude '--dangerously-skip-permissions' '--resume' 'session-1' '--fork-session' ${NO_PREFLIGHT} --plugin-dir '${pluginDir}'`
    )
  })
})
