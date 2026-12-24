import { homedir } from 'node:os'
import * as nodePath from 'node:path'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'

export type ClaudeSettingsLocation = {
  platform?: NodeJS.Platform
  configDir?: string
  homeDir?: string
}

function resolveUserHomeDir(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  explicitHomeDir?: string
): string {
  const explicit = explicitHomeDir?.trim()
  if (explicit) {
    return explicit
  }
  if (platform === 'win32') {
    const userProfile = readEnvironmentVariable(env, 'USERPROFILE', platform)?.trim()
    if (userProfile) {
      return userProfile
    }
  }
  const home = readEnvironmentVariable(env, 'HOME', platform)?.trim()
  return home || homedir()
}

export function resolveClaudeSettingsFilePath(
  env: Readonly<Record<string, string | undefined>>,
  options: ClaudeSettingsLocation = {}
): string {
  const platform = options.platform ?? process.platform
  const pathApi = platform === 'win32' ? nodePath.win32 : nodePath.posix
  const configDir =
    options.configDir?.trim() ||
    readEnvironmentVariable(env, 'CLAUDE_CONFIG_DIR', platform)?.trim() ||
    pathApi.join(resolveUserHomeDir(env, platform, options.homeDir), '.claude')
  return pathApi.join(configDir, 'settings.json')
}
