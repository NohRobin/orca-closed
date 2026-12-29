import { lstat, readlink } from 'node:fs/promises'
import { posix, resolve, win32 } from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import {
  isInternalModelUrl,
  systemHostAddresses,
  type HostAddressLookup
} from '../opencode/provider-guard/internal-model-host'
import { classifyDriveLetters } from '../wsl/filesystem/drive-letter-kinds'

export type InternalPathRefusal = 'external-address' | 'invalid-location'

export type InternalPathOptions = {
  env?: Readonly<Record<string, string | undefined>>
  platform?: NodeJS.Platform
  resolveHost?: HostAddressLookup
  /** What the link at `path` points at, or null for anything else. Must not follow it. */
  readLink?: (path: string) => Promise<string | null>
  /** The share a drive letter is mapped to, null for a disk of this computer, undefined if unknown. */
  driveShare?: (letter: string) => Promise<string | null | undefined>
}

const MAX_LINKS = 40
/** A drive letter can be mapped to another share while the app runs. */
const REMAP_CHECK_MS = 60_000

async function readLinkItself(path: string): Promise<string | null> {
  return (await lstat(path)).isSymbolicLink() ? readlink(path) : null
}

// Windows starts from a system drive of its own, so C: is never a share.
async function mappedDriveShare(letter: string): Promise<string | null | undefined> {
  return letter === 'C'
    ? null
    : (await classifyDriveLetters([letter], undefined, REMAP_CHECK_MS)).find(
        (kind) => kind.letter === letter
      )?.share
}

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
 *  answer is the path without its links. What cannot be checked is refused. */
export async function checkInternalPath(
  path: string,
  options: InternalPathOptions = {}
): Promise<{ ok: true; path: string } | { ok: false; reason: InternalPathRefusal }> {
  const platform = options.platform ?? process.platform
  const readLink = options.readLink ?? readLinkItself
  const driveShare = options.driveShare ?? mappedDriveShare
  let refusal: InternalPathRefusal | null = null

  /** Where an absolute path starts, once that place may be opened. */
  const enter = async (
    absolute: string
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
    const share = await driveShare(letter)
    const shareHost = share ? uncHostOf(share) : null
    if (share === undefined || (share && !shareHost)) {
      return null
    }
    refusal = shareHost
      ? await uncHostRefusal(shareHost, options.env ?? process.env, options.resolveHost)
      : null
    return refusal ? null : { root, names, paths: win32 }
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
