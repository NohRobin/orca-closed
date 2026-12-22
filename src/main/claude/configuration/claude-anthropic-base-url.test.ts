import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  hasConfiguredAnthropicBaseUrl,
  resolveClaudeSettingsFilePath
} from './claude-anthropic-base-url'

describe('claude-anthropic-base-url', () => {
  it('resolves CLAUDE_CONFIG_DIR, POSIX HOME, and Windows USERPROFILE settings paths', () => {
    expect(
      resolveClaudeSettingsFilePath({ CLAUDE_CONFIG_DIR: '/custom/claude' }, { platform: 'darwin' })
    ).toBe('/custom/claude/settings.json')
    expect(resolveClaudeSettingsFilePath({ HOME: '/Users/alice' }, { platform: 'darwin' })).toBe(
      '/Users/alice/.claude/settings.json'
    )
    expect(
      resolveClaudeSettingsFilePath({ USERPROFILE: 'C:\\Users\\alice' }, { platform: 'win32' })
    ).toBe('C:\\Users\\alice\\.claude\\settings.json')
  })

  it('returns true when ANTHROPIC_BASE_URL is configured via OS env, settings.json, or managed-settings.json', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orca-claude-baseurl-settings-'))
    try {
      const home = join(root, 'home')
      const defaultClaudeDir = join(home, '.claude')
      const customConfigDir = join(root, 'custom-config')
      const managedFile = join(root, 'managed-settings.json')
      await mkdir(defaultClaudeDir, { recursive: true })
      await mkdir(customConfigDir, { recursive: true })

      // Neither OS env nor settings files configured -> false
      expect(
        await hasConfiguredAnthropicBaseUrl(
          { HOME: home, CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedFile },
          { platform: 'darwin' }
        )
      ).toBe(false)

      // OS env configured -> true even when settings files are absent
      expect(
        await hasConfiguredAnthropicBaseUrl(
          {
            HOME: home,
            CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedFile,
            ANTHROPIC_BASE_URL: 'https://litellm.internal.corp'
          },
          { platform: 'darwin' }
        )
      ).toBe(true)

      // Default ~/.claude/settings.json with UTF-8 BOM -> true
      await writeFile(
        join(defaultClaudeDir, 'settings.json'),
        `\uFEFF${JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://litellm.internal.corp' } })}`
      )
      expect(
        await hasConfiguredAnthropicBaseUrl(
          { HOME: home, CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedFile },
          { platform: 'darwin' }
        )
      ).toBe(true)

      // CLAUDE_CONFIG_DIR overrides default ~/.claude/settings.json
      await writeFile(join(customConfigDir, 'settings.json'), '{not valid json')
      expect(
        await hasConfiguredAnthropicBaseUrl(
          {
            HOME: home,
            CLAUDE_CONFIG_DIR: customConfigDir,
            CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedFile
          },
          { platform: 'darwin' }
        )
      ).toBe(false)

      await writeFile(
        join(customConfigDir, 'settings.json'),
        JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://gateway.internal.corp' } })
      )
      expect(
        await hasConfiguredAnthropicBaseUrl(
          {
            HOME: home,
            CLAUDE_CONFIG_DIR: customConfigDir,
            CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedFile
          },
          { platform: 'darwin' }
        )
      ).toBe(true)

      // managed-settings.json overrides user settings.json (can clear or set)
      await writeFile(managedFile, JSON.stringify({ env: { ANTHROPIC_BASE_URL: '   ' } }))
      expect(
        await hasConfiguredAnthropicBaseUrl(
          {
            HOME: home,
            CLAUDE_CONFIG_DIR: customConfigDir,
            CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedFile
          },
          { platform: 'darwin' }
        )
      ).toBe(false)

      await writeFile(
        managedFile,
        JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://managed.internal.corp' } })
      )
      await rm(join(customConfigDir, 'settings.json'))
      expect(
        await hasConfiguredAnthropicBaseUrl(
          {
            HOME: home,
            CLAUDE_CONFIG_DIR: customConfigDir,
            CLAUDE_CODE_MANAGED_SETTINGS_PATH: managedFile
          },
          { platform: 'darwin' }
        )
      ).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
