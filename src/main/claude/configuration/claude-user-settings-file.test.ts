import { describe, expect, it } from 'vitest'
import { resolveClaudeSettingsFilePath } from './claude-user-settings-file'

describe('claude-user-settings-file', () => {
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
})
