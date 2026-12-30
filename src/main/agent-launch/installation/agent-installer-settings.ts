import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { withoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import { claudeManagedSettingsFile } from '../../claude/configuration/claude-managed-settings-file'
import {
  checkInternalPath,
  type InternalPathOptions,
  type InternalPathRefusal
} from '../../filesystem/internal-path-check'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'

export const ORCA_MANAGED_SETTINGS_PATH_ENV = 'ORCA_MANAGED_SETTINGS_PATH'
export const ORCA_AGENT_INSTALLER_LOCATION_ENV = 'ORCA_AGENT_INSTALLER_LOCATION'
export const ORCA_CLAUDE_INSTALLER_LOCATION_ENV = 'ORCA_CLAUDE_INSTALLER_LOCATION'
export const ORCA_OPENCODE_INSTALLER_LOCATION_ENV = 'ORCA_OPENCODE_INSTALLER_LOCATION'

export type SupportedInstallerAgent = 'claude' | 'opencode'

const orcaManagedSettingsSchema = lazyZodSchema(() =>
  z.object({
    agentInstallerLocations: z
      .object({
        default: z.string().optional(),
        claude: z.string().optional(),
        opencode: z.string().optional(),
        opencode2: z.string().optional()
      })
      .optional(),
    env: z.record(z.string(), z.string()).optional()
  })
)

const claudeManagedEnvSchema = lazyZodSchema(() =>
  z.object({
    env: z.record(z.string(), z.string()).optional()
  })
)

/** Machine-wide Orca administrator settings file (honoring `ORCA_MANAGED_SETTINGS_PATH`). */
export function orcaManagedSettingsFile(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string {
  const override = readEnvironmentVariable(env, ORCA_MANAGED_SETTINGS_PATH_ENV, platform)?.trim()
  if (override) {
    return override.toLowerCase().endsWith('.json')
      ? override
      : join(override, 'managed-settings.json')
  }
  if (platform === 'darwin') {
    return '/Library/Application Support/Orca/managed-settings.json'
  }
  if (platform === 'win32') {
    const programData = readEnvironmentVariable(env, 'PROGRAMDATA', platform) || 'C:\\ProgramData'
    return join(programData, 'Orca', 'managed-settings.json')
  }
  return '/etc/orca/managed-settings.json'
}

export function orcaManagedSettingsDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string {
  return dirname(orcaManagedSettingsFile(env, platform))
}

export class RefusedSettingsPath extends Error {
  constructor(readonly reason: InternalPathRefusal) {
    super(reason)
  }
}

/** Null when absent or unreadable; a path that could leave the company network is never opened. */
async function readJsonFile(path: string, options: InternalPathOptions): Promise<unknown> {
  const checked = await checkInternalPath(path, options)
  if (!checked.ok) {
    throw new RefusedSettingsPath(checked.reason)
  }
  try {
    return JSON.parse(withoutByteOrderMark(await readFile(checked.path, 'utf8')))
  } catch (error) {
    if (!isENOENT(error)) {
      // Never the parser's message, which quotes the file.
      console.warn(
        '[managed-settings] could not read the file:',
        error instanceof SyntaxError ? 'invalid JSON' : errnoCodeOrUnknown(error)
      )
    }
    return null
  }
}

/** The administrator's file as parsed, for each feature to read its own part of. */
export const readOrcaManagedSettings = (
  options: InternalPathOptions & { env: NodeJS.ProcessEnv; platform: NodeJS.Platform } = {
    env: process.env,
    platform: process.platform
  }
): Promise<unknown> => readJsonFile(orcaManagedSettingsFile(options.env, options.platform), options)

function readAgentEnvInstallerLocation(
  env: Readonly<Record<string, string | undefined>>,
  agent: SupportedInstallerAgent,
  platform: NodeJS.Platform
): string | null {
  const specificKey =
    agent === 'claude' ? ORCA_CLAUDE_INSTALLER_LOCATION_ENV : ORCA_OPENCODE_INSTALLER_LOCATION_ENV
  const specific = readEnvironmentVariable(env, specificKey, platform)?.trim()
  if (specific) {
    return specific
  }
  const shared = readEnvironmentVariable(env, ORCA_AGENT_INSTALLER_LOCATION_ENV, platform)?.trim()
  return shared || null
}

export async function readRawConfiguredInstallerLocation(
  agent: SupportedInstallerAgent,
  options: InternalPathOptions & { env: NodeJS.ProcessEnv; platform: NodeJS.Platform }
): Promise<string | null> {
  const { env, platform } = options
  const fromEnv = readAgentEnvInstallerLocation(env, agent, platform)
  if (fromEnv) {
    return fromEnv
  }

  const orcaRaw = await readOrcaManagedSettings(options)
  const orcaParsed = orcaManagedSettingsSchema.safeParse(orcaRaw)
  if (orcaParsed.success) {
    const locations = orcaParsed.data.agentInstallerLocations
    const fromLocations =
      (agent === 'claude'
        ? locations?.claude
        : (locations?.opencode ?? locations?.opencode2)
      )?.trim() || locations?.default?.trim()
    if (fromLocations) {
      return fromLocations
    }
    if (orcaParsed.data.env) {
      const fromManagedEnv = readAgentEnvInstallerLocation(orcaParsed.data.env, agent, platform)
      if (fromManagedEnv) {
        return fromManagedEnv
      }
    }
  }

  if (agent === 'claude') {
    const claudeRaw = await readJsonFile(claudeManagedSettingsFile(env, platform), options)
    const claudeParsed = claudeManagedEnvSchema.safeParse(claudeRaw)
    if (claudeParsed.success && claudeParsed.data.env) {
      const fromClaudeManagedEnv = readAgentEnvInstallerLocation(
        claudeParsed.data.env,
        agent,
        platform
      )
      if (fromClaudeManagedEnv) {
        return fromClaudeManagedEnv
      }
    }
  }

  return null
}
