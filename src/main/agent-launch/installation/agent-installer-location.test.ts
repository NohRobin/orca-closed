import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  openAgentInstallerLocation,
  resolveAgentInstallerLocation,
  validateInstallerLocation,
  type AgentInstallerLocationOpener
} from './agent-installer-location'
import {
  ORCA_AGENT_INSTALLER_LOCATION_ENV,
  ORCA_CLAUDE_INSTALLER_LOCATION_ENV,
  ORCA_MANAGED_SETTINGS_PATH_ENV,
  ORCA_OPENCODE_INSTALLER_LOCATION_ENV
} from './agent-installer-settings'

describe('agent-installer-location', () => {
  let root = ''
  let opener: AgentInstallerLocationOpener

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'orca-installer-location-')))
    opener = {
      openExternalUrl: vi.fn(async () => {}),
      openDirectory: vi.fn(async () => ''),
      revealInFileManager: vi.fn(() => {})
    }
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('resolves per-agent and shared env vars and Orca/Claude managed-settings.json', async () => {
    const sharedDir = join(root, 'shared-installers')
    const claudeDir = join(root, 'claude-installers')
    const opencodeUrl = 'http://software.internal/agents/opencode'
    mkdirSync(sharedDir, { recursive: true })
    mkdirSync(claudeDir, { recursive: true })

    const orcaManagedPath = join(root, 'orca-managed-settings.json')
    writeFileSync(
      orcaManagedPath,
      JSON.stringify({
        agentInstallerLocations: {
          default: sharedDir,
          opencode: opencodeUrl
        }
      })
    )

    // Per-agent env var overrides shared env var and managed-settings.json.
    expect(
      await resolveAgentInstallerLocation('claude', {
        env: {
          [ORCA_MANAGED_SETTINGS_PATH_ENV]: orcaManagedPath,
          [ORCA_AGENT_INSTALLER_LOCATION_ENV]: sharedDir,
          [ORCA_CLAUDE_INSTALLER_LOCATION_ENV]: claudeDir
        }
      })
    ).toEqual({ configured: true, kind: 'path', location: claudeDir })

    // Falls back to Orca managed-settings.json for both opencode and default.
    expect(
      await resolveAgentInstallerLocation('opencode', {
        env: { [ORCA_MANAGED_SETTINGS_PATH_ENV]: orcaManagedPath }
      })
    ).toEqual({ configured: true, kind: 'url', location: opencodeUrl })

    expect(
      await resolveAgentInstallerLocation('opencode2', {
        env: { [ORCA_MANAGED_SETTINGS_PATH_ENV]: orcaManagedPath }
      })
    ).toEqual({ configured: true, kind: 'url', location: opencodeUrl })

    expect(
      await resolveAgentInstallerLocation('claude', {
        env: { [ORCA_MANAGED_SETTINGS_PATH_ENV]: orcaManagedPath }
      })
    ).toEqual({ configured: true, kind: 'path', location: sharedDir })

    // Reads Claude managed-settings.json env block when Orca managed settings are absent.
    const claudeManagedPath = join(root, 'claude-managed-settings.json')
    writeFileSync(
      claudeManagedPath,
      JSON.stringify({ env: { [ORCA_CLAUDE_INSTALLER_LOCATION_ENV]: claudeDir } })
    )
    expect(
      await resolveAgentInstallerLocation('claude', {
        env: {
          [ORCA_MANAGED_SETTINGS_PATH_ENV]: join(root, 'missing-orca.json'),
          CLAUDE_CODE_MANAGED_SETTINGS_PATH: claudeManagedPath
        }
      })
    ).toEqual({ configured: true, kind: 'path', location: claudeDir })
  })

  it('rejects external URLs, external UNC hosts, credentials in URLs, and non-http URI schemes', async () => {
    const publicDns = async () => ['93.184.216.34']
    for (const externalUrl of [
      'https://claude.ai/install.sh',
      'https://opencode.ai/install',
      'https://github.com/example/releases'
    ]) {
      expect(await validateInstallerLocation(externalUrl, {}, 'win32', publicDns)).toEqual({
        ok: false,
        reason: 'external-address'
      })
      expect(
        await openAgentInstallerLocation('claude', opener, {
          env: { [ORCA_CLAUDE_INSTALLER_LOCATION_ENV]: externalUrl },
          platform: 'win32',
          resolveHost: publicDns
        })
      ).toEqual({ ok: false, reason: 'external-address' })
    }

    expect(
      await validateInstallerLocation(
        '\\\\public.example.com\\software\\orca',
        {},
        'win32',
        publicDns
      )
    ).toEqual({ ok: false, reason: 'external-address' })

    for (const invalid of [
      'http://user:pass@software.internal/agents',
      'file:///C:/installers/claude.exe',
      'javascript:alert(1)',
      'relative/folder'
    ]) {
      expect(await validateInstallerLocation(invalid, {}, 'win32', publicDns)).toEqual({
        ok: false,
        reason: 'invalid-location'
      })
    }

    expect(opener.openExternalUrl).not.toHaveBeenCalled()
    expect(opener.openDirectory).not.toHaveBeenCalled()
    expect(opener.revealInFileManager).not.toHaveBeenCalled()
  })

  // Anyone on a Windows computer may create C:\\ProgramData\\Orca, so its contents are not trusted.
  it.each([
    '\\\\public.example.com@SSL\\DavWWWRoot\\software',
    '\\\\public.example.com@80\\software',
    '\\\\public.example.com@10.0.0.1\\software',
    '//public.example.com@SSL@443/software',
    '\\\\public.example.com#.internal\\software',
    '\\\\public.example.com?.internal\\software',
    '\\\\public%2Eexample%2Ecom\\software',
    '\\\\?\\UNC\\public.example.com\\software',
    '\\\\.\\UNC\\public.example.com\\software',
    '\\/public.example.com\\software'
  ])('does not open the disguised external share %s', async (location) => {
    const file = join(root, 'managed-settings.json')
    writeFileSync(file, JSON.stringify({ agentInstallerLocations: { default: location } }))
    const result = await openAgentInstallerLocation('claude', opener, {
      env: { [ORCA_MANAGED_SETTINGS_PATH_ENV]: file },
      platform: 'win32',
      resolveHost: async () => ['93.184.216.34']
    })
    expect(['external-address', 'invalid-location']).toContain(result.ok ? 'opened' : result.reason)
  })

  it('allows internal URLs, vouched ORCA_INTERNAL_MODEL_HOSTS, and internal UNC shares', async () => {
    const publicDns = async () => ['93.184.216.34']
    expect(
      await openAgentInstallerLocation('opencode', opener, {
        env: {
          [ORCA_OPENCODE_INSTALLER_LOCATION_ENV]: 'http://mirror.company.com/agents/opencode',
          ORCA_INTERNAL_MODEL_HOSTS: 'mirror.company.com'
        },
        resolveHost: publicDns
      })
    ).toEqual({
      ok: true,
      action: 'opened-url',
      location: 'http://mirror.company.com/agents/opencode'
    })
    expect(opener.openExternalUrl).toHaveBeenCalledWith('http://mirror.company.com/agents/opencode')

    expect(
      await validateInstallerLocation(
        '\\\\fileserver.internal\\software\\orca',
        {},
        'win32',
        publicDns
      )
    ).toEqual({
      ok: true,
      kind: 'path',
      location: '\\\\fileserver.internal\\software\\orca'
    })
  })

  it('opens plain folders directly, reveals files and app bundles without executing, and refuses missing paths', async () => {
    const folder = join(root, 'installers')
    mkdirSync(folder, { recursive: true })
    const exeFile = join(folder, 'claude-setup.exe')
    writeFileSync(exeFile, 'MZ-fake-installer')
    const bundleDir = join(folder, 'Installer.app')
    mkdirSync(bundleDir, { recursive: true })

    // Plain folder opens in file manager.
    expect(
      await openAgentInstallerLocation('claude', opener, {
        env: { [ORCA_CLAUDE_INSTALLER_LOCATION_ENV]: folder }
      })
    ).toEqual({ ok: true, action: 'opened-folder', location: folder })
    expect(opener.openDirectory).toHaveBeenCalledWith(folder)
    expect(opener.revealInFileManager).not.toHaveBeenCalled()

    // Installer file is revealed, NEVER executed via openDirectory.
    vi.mocked(opener.openDirectory).mockClear()
    expect(
      await openAgentInstallerLocation('claude', opener, {
        env: { [ORCA_CLAUDE_INSTALLER_LOCATION_ENV]: exeFile }
      })
    ).toEqual({ ok: true, action: 'revealed-file', location: exeFile })
    expect(opener.openDirectory).not.toHaveBeenCalled()
    expect(opener.revealInFileManager).toHaveBeenCalledWith(exeFile)

    // Launchable .app directory is revealed, NEVER opened directly.
    vi.mocked(opener.revealInFileManager).mockClear()
    expect(
      await openAgentInstallerLocation('claude', opener, {
        env: { [ORCA_CLAUDE_INSTALLER_LOCATION_ENV]: bundleDir }
      })
    ).toEqual({ ok: true, action: 'revealed-file', location: bundleDir })
    expect(opener.openDirectory).not.toHaveBeenCalled()
    expect(opener.revealInFileManager).toHaveBeenCalledWith(bundleDir)

    // Missing path fails closed without invoking shell openers.
    vi.mocked(opener.revealInFileManager).mockClear()
    expect(
      await openAgentInstallerLocation('claude', opener, {
        env: { [ORCA_CLAUDE_INSTALLER_LOCATION_ENV]: join(root, 'does-not-exist') }
      })
    ).toEqual({ ok: false, reason: 'not-found' })
    expect(opener.openDirectory).not.toHaveBeenCalled()
    expect(opener.revealInFileManager).not.toHaveBeenCalled()
  })

  it('ships Korean offline setup docs and keyless JSON examples in the repo and packager config', () => {
    const repoRoot = join(import.meta.dirname, '..', '..', '..', '..')
    const setupGuide = readFileSync(join(repoRoot, 'docs', 'closed-network-setup.ko.md'), 'utf8')
    expect(setupGuide).toContain('ORCA_AGENT_INSTALLER_LOCATION')
    expect(setupGuide).toContain('ORCA_GITEA_TOKEN')

    for (const file of [
      'claude-settings.example.json',
      'opencode.example.json',
      'orca-managed-settings.example.json',
      'mcp.example.json'
    ]) {
      const content = readFileSync(join(repoRoot, 'docs', 'closed-network-examples', file), 'utf8')
      expect(() => JSON.parse(content)).not.toThrow()
      expect(content).not.toMatch(/sk-[a-zA-Z0-9]{10,}|ghp_|glpat-/)
    }

    const builderConfig = readFileSync(
      join(repoRoot, 'config', 'electron-builder.config.cjs'),
      'utf8'
    )
    expect(builderConfig).toContain('closed-network-*.ko.md')
    expect(builderConfig).toContain('closed-network-examples/**/*')
  })
})
