import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { parseJsonWithoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import { resolveClaudeSettingsFilePath } from '../configuration/claude-user-settings-file'
import { resolveClaudeGlobalConfigFileAsync } from '../configuration/claude-folder-trust-file-async'
import { claudeManagedSettingsDir } from '../configuration/claude-managed-settings-file'
import { checkInternalPath } from '../../filesystem/internal-path-check'
import type { ClaudeEnvLayer } from './claude-endpoint-policy'

/** Throws on text Claude Code might read differently, so an unknown address is never assumed. */
export function claudeSettingsLayer(text: string): ClaudeEnvLayer {
  const parsed: unknown = text.trim() ? parseJsonWithoutByteOrderMark(text) : {}
  if (!isRecord(parsed)) {
    throw new Error('Claude Code settings are not a JSON object')
  }
  const env: Record<string, string> = {}
  // Claude turns numbers and booleans into text, so `1` switches a provider on like `"1"`.
  for (const [key, value] of Object.entries(isRecord(parsed.env) ? parsed.env : {})) {
    env[key] = String(value)
  }
  return {
    source: 'file',
    env,
    signsIn: Boolean(parsed.apiKeyHelper) || Boolean(parsed.primaryApiKey)
  }
}

/** Null when absent; a file that exists but cannot be read throws. */
async function readIfPresent(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

/** Claude loads the main checkout's local settings inside its git worktrees. */
async function mainCheckoutFolders(cwd: string): Promise<string[]> {
  for (let folder = resolve(cwd); ; folder = dirname(folder)) {
    const pointer = await readFile(join(folder, '.git'), 'utf8').catch((error: unknown) =>
      isDefinitiveAbsence(error) ? null : ''
    )
    if (pointer === null && dirname(folder) !== folder) {
      continue
    }
    const gitDir = /^gitdir:\s*(.+?)\s*$/m.exec(pointer ?? '')?.[1]
    const worktrees = gitDir ? dirname(resolve(folder, gitDir)) : ''
    if (basename(worktrees) !== 'worktrees' || basename(dirname(worktrees)) !== '.git') {
      return []
    }
    const main = dirname(dirname(worktrees))
    return [...new Set([main, join(main, relative(folder, cwd))])]
  }
}

async function managedSettingsFiles(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform
): Promise<string[]> {
  // Released Claude builds ignore the override variable, so both folders count.
  const folders = [
    claudeManagedSettingsDir({ ...env, CLAUDE_CODE_MANAGED_SETTINGS_PATH: undefined }, platform),
    claudeManagedSettingsDir(env, platform)
  ]
  // Throws for a path that could leave the company network: Claude Code would open it itself.
  const internal = async (path: string): Promise<string> => {
    const checked = await checkInternalPath(path, { env, platform })
    if (!checked.ok) {
      throw new Error('Claude Code managed settings are outside the company network')
    }
    return checked.path
  }
  const files = await Promise.all(
    [...new Set(folders)].map(async (configured) => {
      // Everything below is read where this leads, even if a drive letter is mapped anew meanwhile.
      const folder = await internal(configured)
      const dropIns = await readdir(await internal(join(folder, 'managed-settings.d'))).catch(
        (error: unknown) => {
          if (isDefinitiveAbsence(error)) {
            return []
          }
          throw error
        }
      )
      return [
        join(folder, 'managed-settings.json'),
        ...dropIns
          .filter((name) => name.endsWith('.json'))
          .sort()
          .map((name) => join(folder, 'managed-settings.d', name))
      ]
    })
  )
  return Promise.all(files.flat().map(internal))
}

/** Every settings source a local Claude Code merges, lowest precedence first. */
export async function readClaudeSettingsLayers(input: {
  env: Readonly<Record<string, string | undefined>>
  cwd: string
  /** `--settings` values: inline JSON or a path. */
  settings?: readonly string[]
  platform?: NodeJS.Platform
}): Promise<ClaudeEnvLayer[]> {
  const platform = input.platform ?? process.platform
  const homeDir = (platform === 'win32' ? input.env.USERPROFILE : input.env.HOME) || homedir()
  const [globalConfig, mainFolders, managed] = await Promise.all([
    resolveClaudeGlobalConfigFileAsync({
      env: input.env,
      homeDir,
      style: platform === 'win32' ? 'win32' : 'posix',
      cwd: input.cwd
    }),
    mainCheckoutFolders(input.cwd),
    managedSettingsFiles(input.env, platform)
  ])
  const texts = await Promise.all([
    ...[
      globalConfig,
      resolveClaudeSettingsFilePath(input.env, { platform, homeDir }),
      join(input.cwd, '.claude', 'settings.json'),
      ...[...mainFolders, input.cwd].map((folder) => join(folder, '.claude', 'settings.local.json'))
    ].map(readIfPresent),
    ...(input.settings ?? []).map((value) =>
      value.trim().startsWith('{') ? value : readIfPresent(resolve(input.cwd, value))
    ),
    ...managed.map(readIfPresent)
  ])
  return texts.filter((text) => text !== null).map(claudeSettingsLayer)
}
