import { stat } from 'node:fs/promises'
import { isAbsolute, win32 } from 'node:path'
import type {
  AgentInstallerLocationInfo,
  AgentInstallerOpenResult
} from '../../../shared/agent-launch/installation/agent-installer-location-types'
import { inspectLinkedFile } from '../../ipc/shell/linked-file-inspection'
import {
  checkInternalPath,
  uncHostOf,
  uncHostRefusal,
  type InternalPathOptions
} from '../../filesystem/internal-path-check'
import {
  isInternalModelUrl,
  systemHostAddresses,
  type HostAddressLookup
} from '../../opencode/provider-guard/internal-model-host'
import {
  readRawConfiguredInstallerLocation,
  RefusedSettingsPath,
  type SupportedInstallerAgent
} from './agent-installer-settings'

function normalizeInstallerAgent(agent: string | undefined): SupportedInstallerAgent | null {
  if (agent === 'claude') {
    return 'claude'
  }
  if (agent === 'opencode' || agent === 'opencode2') {
    return 'opencode'
  }
  return null
}

type InstallerLocationOptions = InternalPathOptions & { env?: NodeJS.ProcessEnv }

function isAbsoluteLocalOrUncPath(rawPath: string, platform: NodeJS.Platform): boolean {
  if (uncHostOf(rawPath) !== null) {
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

  const uncHost = uncHostOf(trimmed)
  if (uncHost !== null) {
    const refusal = await uncHostRefusal(uncHost, env, resolveHost)
    if (refusal) {
      return { ok: false, reason: refusal }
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
  options: InstallerLocationOptions = {}
): Promise<AgentInstallerLocationInfo> {
  const normalized = normalizeInstallerAgent(agent)
  if (!normalized) {
    return { configured: false }
  }
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  let raw: string | null
  try {
    raw = await readRawConfiguredInstallerLocation(normalized, { ...options, env, platform })
  } catch (error) {
    if (error instanceof RefusedSettingsPath) {
      return { configured: false, rejectedReason: error.reason }
    }
    throw error
  }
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
  options: InstallerLocationOptions = {}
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

  // From here on only the checked path is opened: a drive letter may lead elsewhere by then.
  const checked = await checkInternalPath(resolved.location, options)
  if (!checked.ok) {
    return { ok: false, reason: checked.reason }
  }
  let stats
  try {
    stats = await stat(checked.path)
  } catch {
    return { ok: false, reason: 'not-found' }
  }

  // Never execute files or launchable bundles (.app, .pkg, etc.): only plain folders open directly.
  if (stats.isDirectory()) {
    const action = await inspectLinkedFile(checked.path)
    if (action === 'open') {
      try {
        const errorMessage = await opener.openDirectory(checked.path)
        return errorMessage.length === 0
          ? { ok: true, action: 'opened-folder', location: resolved.location }
          : { ok: false, reason: 'open-failed' }
      } catch {
        return { ok: false, reason: 'open-failed' }
      }
    }
  }

  try {
    opener.revealInFileManager(checked.path)
    return { ok: true, action: 'revealed-file', location: resolved.location }
  } catch {
    return { ok: false, reason: 'open-failed' }
  }
}
