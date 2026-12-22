import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import * as nodePath from 'node:path'
import { hasAnthropicBaseUrl } from '../../../shared/agent-launch/environment/agent-outbound-guard-env'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { parseJsonWithoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import { claudeManagedSettingsFile } from './claude-managed-settings-file'

export type AnthropicBaseUrlLookupOptions = {
  platform?: NodeJS.Platform
  configDir?: string
  homeDir?: string
  managedSettingsPath?: string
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
  options: AnthropicBaseUrlLookupOptions = {}
): string {
  const platform = options.platform ?? process.platform
  const pathApi = platform === 'win32' ? nodePath.win32 : nodePath.posix
  const configDir =
    options.configDir?.trim() ||
    readEnvironmentVariable(env, 'CLAUDE_CONFIG_DIR', platform)?.trim() ||
    pathApi.join(resolveUserHomeDir(env, platform, options.homeDir), '.claude')
  return pathApi.join(configDir, 'settings.json')
}

async function readSettingsEnv(filePath: string): Promise<Record<string, string>> {
  try {
    const parsed: unknown = parseJsonWithoutByteOrderMark(await readFile(filePath, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {}
    }
    const rawEnv = (parsed as Record<string, unknown>).env
    if (typeof rawEnv !== 'object' || rawEnv === null || Array.isArray(rawEnv)) {
      return {}
    }
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(rawEnv)) {
      if (typeof value === 'string') {
        env[key] = value
      }
    }
    return env
  } catch {
    return {}
  }
}

/**
 * True when ANTHROPIC_BASE_URL is configured via launch/OS env, Claude's settings.json
 * (`CLAUDE_CONFIG_DIR/settings.json` or `~/.claude/settings.json`), or `managed-settings.json`.
 */
export async function hasConfiguredAnthropicBaseUrl(
  env: Readonly<Record<string, string | undefined>>,
  options: AnthropicBaseUrlLookupOptions = {}
): Promise<boolean> {
  const platform = options.platform ?? process.platform
  if (hasAnthropicBaseUrl(env, platform)) {
    return true
  }
  const userSettingsPath = resolveClaudeSettingsFilePath(env, options)
  const managedSettingsPath =
    options.managedSettingsPath?.trim() || claudeManagedSettingsFile(env, platform)
  const [userEnv, managedEnv] = await Promise.all([
    readSettingsEnv(userSettingsPath),
    readSettingsEnv(managedSettingsPath)
  ])
  // Claude layers managed-settings.json over user settings.json.
  const managedValue = readEnvironmentVariable(managedEnv, 'ANTHROPIC_BASE_URL', platform)
  if (managedValue !== undefined) {
    return managedValue.trim().length > 0
  }
  const userValue = readEnvironmentVariable(userEnv, 'ANTHROPIC_BASE_URL', platform)
  return userValue !== undefined && userValue.trim().length > 0
}
