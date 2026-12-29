import { readFile, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, win32 } from 'node:path'
import { z } from 'zod'
import type {
  AgentInstallerLocationInfo,
  AgentInstallerOpenResult
} from '../../../shared/agent-launch/installation/agent-installer-location-types'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { withoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import { claudeManagedSettingsFile } from '../../claude/configuration/claude-managed-settings-file'
import { inspectLinkedFile } from '../../ipc/shell/linked-file-inspection'
import {
  isInternalModelUrl,
  systemHostAddresses,
  type HostAddressLookup
} from '../../opencode/provider-guard/internal-model-host'

export const ORCA_MANAGED_SETTINGS_PATH_ENV = 'ORCA_MANAGED_SETTINGS_PATH'
export const ORCA_AGENT_INSTALLER_LOCATION_ENV = 'ORCA_AGENT_INSTALLER_LOCATION'
export const ORCA_CLAUDE_INSTALLER_LOCATION_ENV = 'ORCA_CLAUDE_INSTALLER_LOCATION'
export const ORCA_OPENCODE_INSTALLER_LOCATION_ENV = 'ORCA_OPENCODE_INSTALLER_LOCATION'

type SupportedInstallerAgent = 'claude' | 'opencode'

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

function normalizeInstallerAgent(agent: string | undefined): SupportedInstallerAgent | null {
  if (agent === 'claude') {
    return 'claude'
  }
  if (agent === 'opencode' || agent === 'opencode2') {
    return 'opencode'
  }
  return null
}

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

async function readJsonFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(withoutByteOrderMark(await readFile(path, 'utf8')))
  } catch {
    return null
  }
}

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

async function readRawConfiguredInstallerLocation(
  agent: SupportedInstallerAgent,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform
): Promise<string | null> {
  const fromEnv = readAgentEnvInstallerLocation(env, agent, platform)
  if (fromEnv) {
    return fromEnv
  }

  const orcaRaw = await readJsonFile(orcaManagedSettingsFile(env, platform))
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
    const claudeRaw = await readJsonFile(claudeManagedSettingsFile(env, platform))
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

function extractUncHost(rawPath: string): string | null {
  const match = /^(?:\\\\|\/\/)([^\\/]+)[\\/][^\\/]+/.exec(rawPath)
  if (!match) {
    return null
  }
  const host = match[1].trim()
  // Reject extended device prefixes like \\?\ or \\.\ as UNC hostnames.
  if (!host || host === '?' || host === '.') {
    return null
  }
  return host
}

function isAbsoluteLocalOrUncPath(rawPath: string, platform: NodeJS.Platform): boolean {
  if (extractUncHost(rawPath) !== null) {
    return true
  }
  if (platform === 'win32') {
    return win32.isAbsolute(rawPath) && /^[a-zA-Z]:[\\/]/.test(rawPath)
  }
  return isAbsolute(rawPath)
}

function hasUriScheme(raw: string): boolean {
  // Drive letters like C:\... are Windows paths, not URI schemes.
  if (/^[a-zA-Z]:[\\/]/.test(raw)) {
    return false
  }
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)
}

type ValidatedInstallerLocation =
  | { ok: true; kind: 'url'; location: string }
  | { ok: true; kind: 'path'; location: string }
  | { ok: false; reason: 'external-address' | 'invalid-location' }

export async function validateInstallerLocation(
  raw: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
  resolveHost: HostAddressLookup = systemHostAddresses
): Promise<ValidatedInstallerLocation> {
  const trimmed = raw.trim()
  if (!trimmed || /[\r\n\0]/.test(trimmed)) {
    return { ok: false, reason: 'invalid-location' }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL
    try {
      parsed = new URL(trimmed)
    } catch {
      return { ok: false, reason: 'invalid-location' }
    }
    if (parsed.username !== '' || parsed.password !== '') {
      return { ok: false, reason: 'invalid-location' }
    }
    const internal = await isInternalModelUrl(parsed.toString(), env, resolveHost)
    if (!internal) {
      return { ok: false, reason: 'external-address' }
    }
    return { ok: true, kind: 'url', location: parsed.toString() }
  }

  if (hasUriScheme(trimmed)) {
    return { ok: false, reason: 'invalid-location' }
  }

  const uncHost = extractUncHost(trimmed)
  if (uncHost !== null) {
    // Windows reads `host@SSL` or `host@80` as a web share on `host`; a URL would check what follows the @.
    if (!/^(?:[\p{L}\p{N}._-]+|[\da-f:.]+)$/iu.test(uncHost)) {
      return { ok: false, reason: 'invalid-location' }
    }
    const hostUrl = uncHost.includes(':') ? `http://[${uncHost}]/` : `http://${uncHost}/`
    const internal = await isInternalModelUrl(hostUrl, env, resolveHost)
    if (!internal) {
      return { ok: false, reason: 'external-address' }
    }
    return { ok: true, kind: 'path', location: trimmed }
  }

  if (!isAbsoluteLocalOrUncPath(trimmed, platform)) {
    return { ok: false, reason: 'invalid-location' }
  }

  return { ok: true, kind: 'path', location: trimmed }
}

export async function resolveAgentInstallerLocation(
  agent: string | undefined,
  options: {
    env?: NodeJS.ProcessEnv
    platform?: NodeJS.Platform
    resolveHost?: HostAddressLookup
  } = {}
): Promise<AgentInstallerLocationInfo> {
  const normalized = normalizeInstallerAgent(agent)
  if (!normalized) {
    return { configured: false }
  }
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const raw = await readRawConfiguredInstallerLocation(normalized, env, platform)
  if (!raw) {
    return { configured: false }
  }
  const validated = await validateInstallerLocation(raw, env, platform, options.resolveHost)
  if (!validated.ok) {
    return { configured: false, rejectedReason: validated.reason }
  }
  return {
    configured: true,
    kind: validated.kind,
    location: validated.location
  }
}

export type AgentInstallerLocationOpener = {
  openExternalUrl: (url: string) => Promise<void>
  openDirectory: (dirPath: string) => Promise<string>
  revealInFileManager: (targetPath: string) => void
}

/**
 * Opens an administrator-configured internal installer URL or folder without ever executing a file.
 * Files (including installers and bundles) are revealed in the file manager instead of launched.
 */
export async function openAgentInstallerLocation(
  agent: string | undefined,
  opener: AgentInstallerLocationOpener,
  options: {
    env?: NodeJS.ProcessEnv
    platform?: NodeJS.Platform
    resolveHost?: HostAddressLookup
  } = {}
): Promise<AgentInstallerOpenResult> {
  const resolved = await resolveAgentInstallerLocation(agent, options)
  if (!resolved.configured) {
    return {
      ok: false,
      reason: resolved.rejectedReason ?? 'not-configured'
    }
  }

  if (resolved.kind === 'url') {
    try {
      await opener.openExternalUrl(resolved.location)
      return { ok: true, action: 'opened-url', location: resolved.location }
    } catch {
      return { ok: false, reason: 'open-failed' }
    }
  }

  let stats
  try {
    stats = await stat(resolved.location)
  } catch {
    return { ok: false, reason: 'not-found' }
  }

  // Never execute files or launchable bundles (.app, .pkg, etc.): only plain folders open directly.
  if (stats.isDirectory()) {
    const action = await inspectLinkedFile(resolved.location)
    if (action === 'open') {
      try {
        const errorMessage = await opener.openDirectory(resolved.location)
        return errorMessage.length === 0
          ? { ok: true, action: 'opened-folder', location: resolved.location }
          : { ok: false, reason: 'open-failed' }
      } catch {
        return { ok: false, reason: 'open-failed' }
      }
    }
  }

  try {
    opener.revealInFileManager(resolved.location)
    return { ok: true, action: 'revealed-file', location: resolved.location }
  } catch {
    return { ok: false, reason: 'open-failed' }
  }
}
