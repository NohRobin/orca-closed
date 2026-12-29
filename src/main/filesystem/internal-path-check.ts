import { lstat, readlink } from 'node:fs/promises'
import { posix, resolve, win32 } from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import {
  isInternalModelUrl,
  systemHostAddresses,
  type HostAddressLookup
} from '../opencode/provider-guard/internal-model-host'
import { currentDriveLetterTarget } from './drive-letter-target'

export type InternalPathRefusal = 'external-address' | 'invalid-location'

export type InternalPathOptions = {
  env?: Readonly<Record<string, string | undefined>>
  platform?: NodeJS.Platform
  resolveHost?: HostAddressLookup
  /** What the link at `path` points at, or null for anything else. Must not follow it. */
  readLink?: (path: string) => Promise<string | null>
  /** Where a drive letter leads now: a path, null for a disk of this computer, undefined if unknown. */
  driveTarget?: (letter: string) => Promise<string | null | undefined>
}

const MAX_LINKS = 40

async function readLinkItself(path: string): Promise<string | null> {
  return (await lstat(path)).isSymbolicLink() ? readlink(path) : null
}

// The disk Windows runs from can't become a share, so the usual path asks nothing.
const driveLetterTarget = async (letter: string): Promise<string | null | undefined> =>
  `${letter}:` === (process.env.SystemDrive ?? 'C:').toUpperCase()
    ? null
    : currentDriveLetterTarget(letter)

/** The server of a `\\server\share` path; null for every other form, `\\?\` and `\\.\` included. */
export function uncHostOf(path: string): string | null {
  const host = /^[\\/]{2}([^\\/]+)[\\/]+[^\\/]/.exec(path)?.[1]?.trim()
  return !host || host === '?' || host === '.' ? null : host
}

/** Why a share's server may not be contacted, or null when it is inside the company network. */
export async function uncHostRefusal(
  host: string,
  env: Readonly<Record<string, string | undefined>>,
  resolveHost: HostAddressLookup = systemHostAddresses
): Promise<InternalPathRefusal | null> {
  // Windows reads `host@SSL` or `host@80` as a web share on `host`; a URL would check what follows the @.
  if (!/^(?:[\p{L}\p{N}._-]+|[\da-f:.]+)$/iu.test(host)) {
    return 'invalid-location'
  }
  const url = host.includes(':') ? `http://[${host}]/` : `http://${host}/`
  return (await isInternalModelUrl(url, env, resolveHost)) ? null : 'external-address'
}

/** Whether opening `path` stays on this computer or an internal share, decided before anything on the
 *  way is opened: each link is read, not followed, and where it leads is checked the same way. The
 *  answer is the path without its links and mapped drives: open that one, since the letter may lead
 *  elsewhere a moment later. What cannot be checked is refused. */
export async function checkInternalPath(
  path: string,
  options: InternalPathOptions = {}
): Promise<{ ok: true; path: string } | { ok: false; reason: InternalPathRefusal }> {
  const platform = options.platform ?? process.platform
  const readLink = options.readLink ?? readLinkItself
  const driveTarget = options.driveTarget ?? driveLetterTarget
  let refusal: InternalPathRefusal | null = null

  /** Where an absolute path starts, once that place may be opened. */
  const enter = async (
    absolute: string,
    drives = 0
  ): Promise<{ root: string; names: string[]; paths: typeof posix } | null> => {
    // On Windows a root without a drive is the current drive's.
    const full = /^[\\/](?![\\/])/.test(absolute) ? resolve(absolute) : absolute
    // The kernel's own spelling of a device path.
    if (/^[\\/]\?\?[\\/]/.test(absolute)) {
      return null
    }
    if (platform !== 'win32' || /^\/(?!\/)/.test(full)) {
      return posix.isAbsolute(full) ? { root: '/', names: full.split('/'), paths: posix } : null
    }
    const plain = win32.normalize(
      full
        .replace(/^[\\/]{2}\?[\\/]UNC[\\/]/i, '\\\\')
        .replace(/^[\\/]{2}\?[\\/](?=[a-z]:[\\/])/i, '')
    )
    const { root } = win32.parse(plain)
    const names = plain.slice(root.length).split('\\')
    const host = uncHostOf(plain)
    if (host !== null) {
      refusal = await uncHostRefusal(host, options.env ?? process.env, options.resolveHost)
      return refusal ? null : { root, names, paths: win32 }
    }
    const letter = /^([a-z]):\\/i.exec(root)?.[1]?.toUpperCase()
    if (!letter) {
      // A folder mounted from another disk of this computer; every other device path is refused.
      return /^\\\\\?\\Volume\{[\da-f-]+\}\\/i.test(plain) ? { root, names, paths: win32 } : null
    }
    const target = await driveTarget(letter)
    if (target === null) {
      return { root, names, paths: win32 }
    }
    // A folder standing in for a drive may itself be on another such drive.
    const lead =
      target === undefined || drives >= MAX_LINKS ? null : await enter(target, drives + 1)
    return lead && { ...lead, names: [...lead.names, ...names] }
  }

  let place = await enter(path)
  let current = place?.root ?? ''
  let links = 0
  while (place && place.names.length > 0) {
    const name = place.names.shift()!
    if (name === '' || name === '.') {
      continue
    }
    if (name === '..') {
      current = place.paths.dirname(current)
      continue
    }
    const next: string = place.paths.join(current, name)
    let target: string | null
    try {
      target = await readLink(next)
    } catch (error) {
      if (isDefinitiveAbsence(error)) {
        return { ok: true, path: place.paths.join(next, ...place.names) }
      }
      return { ok: false, reason: 'invalid-location' }
    }
    if (target === null) {
      current = next
      continue
    }
    links += 1
    if (links > MAX_LINKS) {
      return { ok: false, reason: 'invalid-location' }
    }
    if (place.paths.isAbsolute(target)) {
      const entered = await enter(target)
      place = entered && { ...entered, names: [...entered.names, ...place.names] }
      current = entered?.root ?? ''
    } else {
      place = {
        ...place,
        names: [...target.split(place.paths === win32 ? /[\\/]/ : '/'), ...place.names]
      }
    }
  }
  return place ? { ok: true, path: current } : { ok: false, reason: refusal ?? 'invalid-location' }
}

/** `checkInternalPath` for a caller that skips what it may not open. */
export async function internalPathOrNull(
  path: string,
  options?: InternalPathOptions
): Promise<string | null> {
  const checked = await checkInternalPath(path, options)
  return checked.ok ? checked.path : null
}
