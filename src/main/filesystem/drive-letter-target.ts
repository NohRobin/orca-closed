// Where a drive letter leads right now, asked from Windows each time. A letter can be mapped to another
// server at any moment, so nothing here is remembered and a failure is an unknown, never a guess.
import { loadWindowsSecurityAsync } from '../../shared/secure-storage/windows-security-addon'

// GetDriveTypeW: removable, fixed, CD-ROM and RAM disks. Never 4, a network drive.
const DISK_TYPES = new Set([2, 3, 5, 6])

/** The absolute path a letter stands for (a share, or a `subst` folder), null for a disk of this
 *  computer, undefined when Windows doesn't say. */
export function parseDriveLetterTarget(
  target: { device: string; type: number } | null
): string | null | undefined {
  if (!target) {
    return undefined
  }
  const { device, type } = target
  const share =
    /^\\\?\?\\UNC\\(.+)$/i.exec(device)?.[1] ??
    // `\Device\LanmanRedirector\;F:000000000001a2b3\server\share`, and the same of other redirectors.
    /^\\Device\\.*;[A-Z]:[\da-f]*\\(.+)$/i.exec(device)?.[1]
  if (share) {
    return `\\\\${share}`
  }
  const folder = /^\\\?\?\\([A-Z]:.*)$/i.exec(device)?.[1]
  if (folder) {
    return /^[A-Z]:$/i.test(folder) ? `${folder}\\` : folder
  }
  return /^\\Device\\/i.test(device) && DISK_TYPES.has(type) ? null : undefined
}

export async function currentDriveLetterTarget(letter: string): Promise<string | null | undefined> {
  const loaded = await loadWindowsSecurityAsync()
  if ('error' in loaded) {
    console.warn('[drive-letter-target] Windows could not be asked where a drive leads')
    return undefined
  }
  try {
    return parseDriveLetterTarget(loaded.addon.driveLetterTarget(letter))
  } catch {
    return undefined
  }
}
