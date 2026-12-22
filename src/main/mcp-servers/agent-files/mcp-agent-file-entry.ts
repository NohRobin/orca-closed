// The entries an Orca keeps for its servers in an agent's own MCP file, read back by name.
import { createHash } from 'node:crypto'
import { basename } from 'node:path'

const instanceHash = (userDataPath: string): string =>
  createHash('sha256').update(userDataPath).digest('hex')

function entrySuffix(userDataPath: string): string {
  const folder = basename(userDataPath)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .slice(0, 24)
  return `-${folder || 'orca'}-${instanceHash(userDataPath).slice(0, 6)}`
}

/** The host server an entry this Orca wrote stands for, by name; null for anyone else's entry. */
export function mcpHostServerNameOfEntry(
  entryName: string,
  entryEnv: Readonly<Record<string, string>> | undefined,
  userDataPath: string
): string | null {
  const suffix = entrySuffix(userDataPath)
  return entryEnv?.ORCA_USER_DATA_PATH === userDataPath && entryName.endsWith(suffix)
    ? entryName.slice(0, entryName.length - suffix.length)
    : null
}
