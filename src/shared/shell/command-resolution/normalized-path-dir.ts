import { posix, win32 } from 'node:path'

export const normalizePathDir = (entry: string, platform: NodeJS.Platform): string => {
  const s = entry.trim()
  return platform === 'win32'
    ? win32
        .normalize(s.replace(/^"(.*)"$/, '$1').trim())
        .replace(/[\\/]+$/, '')
        .toLowerCase()
    : posix.normalize(s).replace(/\/+$/, '')
}
