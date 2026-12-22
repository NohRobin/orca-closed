// ACP has no standard channel for standing instructions; each agent takes them its own way.

import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { nativeChatScratchFolderName } from '../../native-chat/conversation-files/native-chat-scratch-folder'
import { withOpenCodeInstructionsFile } from '../../opencode/opencode-inline-config'
import type { AcpLaunchSpec } from './acp-launch-contract'
import type { InitializeResponse } from '../generated/acp-protocol.generated'
import { acpAgentName } from '../session/acp-structured-agent-definitions'
import { clearEarlierRunsOnce } from './acp-instructions-earlier-runs'
import {
  openCodeSourceConfigDirectory,
  openCodeTakesConfigDirInstructions,
  writeOpenCodeInstructionsConfigDir
} from '../../opencode/opencode-instructions-config-dir'

/** What a launch adds so the agent's own system prompt carries the instructions. */
export type AcpInstructionsLaunch = {
  /** After the agent's own arguments. */
  args?: string[]
  env?: Record<string, string>
  /** `_meta` on `session/new`. */
  sessionMeta?: Record<string, unknown>
  /** Resume-only `_meta` for shared servers (e.g. per-chat visuals scratch path). */
  resumeSessionMeta?: Record<string, unknown>
  /** Whether the agent's `initialize` says it takes `sessionMeta`; a session it doesn't never opens. */
  takesSessionMeta?: (initialized: InitializeResponse) => boolean
  /** An agent that doesn't take `sessionMeta` starts without it instead of refusing to start. */
  sessionMetaOptional?: true
  /** Runs around every `session/new` and `session/load` in the session's folder; returns what undoes it. */
  aroundSessionOpen?: (cwd: string) => Promise<() => Promise<void>>
  /** Removes what this launch wrote once its child has exited or the launch is abandoned. */
  release?: () => Promise<void>
}

/** Opens a session with what `aroundSessionOpen` places there for the open. A failed undo never
 *  fails the open: an accepted reopen must not be replaced by a new session over it. */
export async function withAcpSessionOpen<T>(
  launch: Pick<AcpInstructionsLaunch, 'aroundSessionOpen'>,
  cwd: string,
  open: () => Promise<T>
): Promise<T> {
  const undo = await launch.aroundSessionOpen?.(cwd)
  try {
    return await open()
  } finally {
    await undo?.().catch((error: unknown) => {
      console.warn('[acp] removing what a session open placed failed', error)
    })
  }
}

export type AcpInstructionsDelivery = {
  /** Every start of the agent gives it the current text, a reopened conversation included;
   *  otherwise a reopened one keeps the text it began with. */
  eachStart: boolean
  launch: AcpInstructionsLaunchInput
  /** Optional resume-only session `_meta` delivering a shared server's per-chat visuals scratch path. */
  resumeVisualsMeta?: (scratchFolder: string) => Record<string, unknown>
}

type AcpInstructionsLaunchInput = (input: {
  text: string
  /** Writes the text to a file only this host's user can read, and returns its path. */
  file: () => Promise<string>
  /** Writes `content` at `path` inside a folder of this chat's own that only this host's user can
   *  read, and returns the folder. */
  folder: (path: string, content: string) => Promise<string>
  /** Makes a new, empty folder only this host's user can read, for this launch, and returns its path. */
  emptyFolder: () => Promise<string>
  /** What the child will see, inherited values included. */
  env: Readonly<Record<string, string>>
  /** The folder the agent runs in, on this host. */
  cwd: string
  /** The launched program's version; null when its check could not tell. */
  version: string | null
}) => Promise<AcpInstructionsLaunch | null>

const givenEachStart = (launch: AcpInstructionsLaunchInput): AcpInstructionsDelivery => ({
  eachStart: true,
  launch
})

/** OpenCode 1.x: appended to the user's own inline instructions in `variable`, never
 *  replacing them. */
function inlineConfigInstructions(variable: string): AcpInstructionsLaunchInput {
  return async ({ env, file }) => {
    const content = withOpenCodeInstructionsFile(env[variable], await file())
    return content === null ? null : { env: { [variable]: content } }
  }
}

const deliverOpenCode1Instructions = inlineConfigInstructions('OPENCODE_CONFIG_CONTENT')
/** 1.x: inline, as above. 2.x ignores inline instructions, so they follow the user's own global
 *  AGENTS.md in a config folder that links the rest of theirs. */
export const deliverOpenCodeInstructions = givenEachStart(
  async (input): Promise<AcpInstructionsLaunch | null> => {
    const { text, emptyFolder, env, version } = input
    if (openCodeTakesConfigDirInstructions(version)) {
      const configDir = await emptyFolder()
      const release = () => removeTreeKeepingLinkTargets(configDir)
      await writeOpenCodeInstructionsConfigDir(
        configDir,
        openCodeSourceConfigDirectory(env),
        text
      ).catch(async (error: unknown) => {
        await release()
        throw error
      })
      return { env: { OPENCODE_CONFIG_DIR: configDir }, release }
    }
    return deliverOpenCode1Instructions(input)
  }
)

async function instructionsRoot(dataDirectory: string, sessionId: string): Promise<string> {
  const root = join(dataDirectory, 'acp-instructions')
  await clearEarlierRunsOnce(root, sessionId, (path) => rm(path, { recursive: true, force: true }))
  await mkdir(root, { recursive: true, mode: 0o700 })
  return root
}

// Replaced whole, so a running child of the same chat never reads a half-written file.
async function replaceFile(path: string, content: string): Promise<void> {
  const staged = `${path}.${randomUUID()}`
  await writeFile(staged, content, { mode: 0o600 })
  await rename(staged, path)
}

/** One file per chat, rewritten at each launch. */
export async function writeAcpInstructionsFile(
  dataDirectory: string,
  sessionId: string,
  text: string
): Promise<string> {
  const path = join(
    await instructionsRoot(dataDirectory, sessionId),
    `${nativeChatScratchFolderName(sessionId)}.md`
  )
  await replaceFile(path, text)
  return path
}

/** One folder per chat, its file rewritten at each launch; returns the folder. */
export async function writeAcpInstructionsFolder(
  dataDirectory: string,
  sessionId: string,
  path: string,
  content: string
): Promise<string> {
  const dir = join(
    await instructionsRoot(dataDirectory, sessionId),
    nativeChatScratchFolderName(sessionId)
  )
  const target = join(dir, path)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  await replaceFile(target, content)
  return dir
}

/** Removes a tree, unlinking links and junctions rather than descending into them (#1083). */
async function removeTreeKeepingLinkTargets(path: string): Promise<void> {
  const stats = await lstat(path).catch(() => null)
  if (!stats) {
    return
  }
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    await unlink(path).catch(() => undefined)
    return
  }
  for (const name of await readdir(path).catch(() => [])) {
    await removeTreeKeepingLinkTargets(join(path, name))
  }
  await rmdir(path).catch(() => undefined)
}

/** A new folder per launch, so a child still running from an earlier one keeps reading its own.
 *  Folders may link into the user's files, so clearing never follows a link (#1083). */
export async function makeAcpInstructionsFolder(
  dataDirectory: string,
  sessionId: string
): Promise<string> {
  const root = join(dataDirectory, 'acp-instructions-folders')
  const name = `${nativeChatScratchFolderName(sessionId)}-${randomUUID()}`
  await clearEarlierRunsOnce(root, sessionId, removeTreeKeepingLinkTargets, name)
  const path = join(root, name)
  await mkdir(path, { recursive: true, mode: 0o700 })
  return path
}

/** Null for a session without instructions; throws when the agent cannot take them, so the session
 *  never starts without them. */
export async function acpLaunchInstructions(
  spec: Pick<AcpLaunchSpec, 'agent' | 'instructions'>,
  dataDirectory: string,
  input: {
    sessionId: string
    text: string | null
    env: Readonly<Record<string, string>>
    cwd: string
    version?: string | null
  }
): Promise<AcpInstructionsLaunch | null> {
  const { text } = input
  if (!text) {
    return null
  }
  const delivered = await spec.instructions?.launch({
    text,
    env: input.env,
    cwd: input.cwd,
    file: () => writeAcpInstructionsFile(dataDirectory, input.sessionId, text),
    folder: (path, content) =>
      writeAcpInstructionsFolder(dataDirectory, input.sessionId, path, content),
    emptyFolder: () => makeAcpInstructionsFolder(dataDirectory, input.sessionId),
    version: input.version ?? null
  })
  if (!delivered) {
    throw new Error(
      `${acpAgentName(spec.agent)} cannot take this chat's standing instructions, so it did not start`
    )
  }
  return delivered
}
