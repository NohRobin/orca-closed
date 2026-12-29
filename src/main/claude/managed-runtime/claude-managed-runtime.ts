// Orca's own Claude Code follows the user's Claude update channel; chats prefer the user's own install.

import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { withoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import type { ManagedRuntime, ManagedRuntimePin } from '../../node-runtime/managed-runtime-release'
import { followLatestRelease } from '../../node-runtime/managed-runtime-latest-release'
import { requireRuntimeAnswersVersion } from '../../node-runtime/managed-runtime-version-check'
import {
  claudeManagedSettingsFile,
  readableClaudeManagedSettingsFile
} from '../configuration/claude-managed-settings-file'

const channelSettingsSchema = lazyZodSchema(() =>
  z.object({
    autoUpdatesChannel: z.enum(['latest', 'stable']).optional()
  })
)

type ClaudeUpdateChannel = 'latest' | 'stable'
const channelReads = new Map<string, Promise<ClaudeUpdateChannel>>()

/** Claude's own `autoUpdatesChannel`; managed settings win over the user's, and Claude defaults to latest. */
export function claudeUpdateChannel(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Promise<ClaudeUpdateChannel> {
  const configDir = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  const userFile = join(configDir, 'settings.json')
  const key = JSON.stringify([userFile, claudeManagedSettingsFile(env, platform)])
  const pending = channelReads.get(key)
  if (pending) {
    return pending
  }
  // Keep raw reads shared until settlement even when their release lookup is cancelled.
  const read = Promise.all(
    [userFile, readableClaudeManagedSettingsFile(env, platform)].map(async (file) => {
      try {
        const path = await file
        if (path === null) {
          return undefined
        }
        return channelSettingsSchema.safeParse(
          JSON.parse(withoutByteOrderMark(await readFile(path, 'utf8')))
        ).data?.autoUpdatesChannel
      } catch {
        return undefined
      }
    })
  )
    .then((channels) => channels.findLast((channel) => channel !== undefined) ?? 'latest')
    .finally(() => channelReads.delete(key))
  channelReads.set(key, read)
  return read
}

async function fetchLatestPin(_signal?: AbortSignal): Promise<ManagedRuntimePin | null> {
  return null
}

async function validateClaudeRelease(
  folder: string,
  pin: ManagedRuntimePin,
  signal: AbortSignal
): Promise<void> {
  await requireRuntimeAnswersVersion(
    claudeManagedExecutable(folder),
    'Claude',
    pin.version,
    (answered) => answered.startsWith(pin.version),
    signal
  )
}

export const CLAUDE_MANAGED_RUNTIME: ManagedRuntime = {
  label: 'Claude',
  root: (dataDirectory) => join(dataDirectory, 'agent-runtimes', 'claude'),
  ...followLatestRelease(fetchLatestPin),
  validate: validateClaudeRelease
}

/** The executable inside a Claude release folder. */
export function claudeManagedExecutable(folder: string): string {
  return join(folder, process.platform === 'win32' ? 'claude.exe' : 'claude')
}
