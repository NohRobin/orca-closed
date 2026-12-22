import { createReadStream } from 'node:fs'
import { basename, dirname } from 'node:path'
import {
  agentSessionRefusalError,
  isAgentSessionRefusalError
} from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { sessionIdFromFileName } from '../../../ai-vault/parsing/session-scanner-accumulator'
import type { AgentType } from '../../../../shared/agent-status/contracts/agent-status-types'
import { extractString } from '../../../../shared/text/trimmed-string'
import { parseJsonObject } from '../../../ai-vault/parsing/session-json-object'

import { readOpenCodeTranscriptSignalViaWorker } from '../../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'
import { adoptedSourceFolder } from './adopted-source-folder'
import {
  encodeClaudeProjectPaths,
  isClaudeProjectOwnBucketName
} from '../../../ai-vault/scanners/claude/claude-project-dir-encoding'
import { resolveNativeChatTranscriptAgent } from '../../../../shared/native-chat/native-chat-agent-support'
import { decodeTranscriptStream } from '../../transcript-streaming/transcript-stream-lines'

export type AdoptedTranscriptSource = {
  providerSessionId: string
  workspaceCwd: string
  /** Host-selected account store, never supplied by a wire caller or persisted. */
  conversationStore?: string
}

type AdoptedSourceIdentity = { sessionId: string | null; cwd: string | null }

export async function assertAdoptedSourceIdentity(
  source: AdoptedTranscriptSource,
  actual: AdoptedSourceIdentity,
  signal?: AbortSignal
): Promise<void> {
  if (actual.sessionId !== source.providerSessionId) {
    throw new Error('The saved conversation does not match the requested provider identity.')
  }
  if (!actual.cwd) {
    throw new Error('This conversation belongs to another directory.')
  }
  // Create resolves a sub-folder conversation's source to that folder, so the import matches exactly.
  if (
    (await adoptedSourceFolder(source.workspaceCwd, actual.cwd, signal)) !== source.workspaceCwd
  ) {
    throw otherFolderRefusal()
  }
}

function otherFolderRefusal() {
  return agentSessionRefusalError(
    'agent_session_identity_required',
    { reason: 'transcriptUnreadable', otherFolder: true },
    'This conversation belongs to another directory.'
  )
}

// Observe metadata from the same lines imported into the journal.
export function adoptedTranscriptSourceObserver(input: {
  agent: AgentType
  filePath: string
  source: AdoptedTranscriptSource
  signal?: AbortSignal
}) {
  let sessionId: string | null =
    input.agent === 'claude' ? sessionIdFromFileName(input.filePath) : null
  let cwd: string | null = null
  /** The conversation's recorded identity, read after every line is observed. */
  const identity = (): AdoptedSourceIdentity => {
    // Moved or copied chats keep their old cwd; Claude resumes from the cwd's bucket regardless.
    if (isWorkspaceCwdBucket(input.agent, input.filePath, input.source.workspaceCwd)) {
      cwd = input.source.workspaceCwd
    }
    return { sessionId, cwd }
  }
  function observeRecord(record: Record<string, unknown> | null): boolean {
    if (!record) {
      return cwd !== null
    }
    if (input.agent === 'claude') {
      sessionId = extractString(record.sessionId) ?? sessionId
      cwd ??= extractString(record.cwd)
    }
    return cwd !== null
  }

  return {
    /** True once the line stream has given the conversation's folder. */
    observe(line: string): boolean {
      return observeRecord(parseJsonObject(line))
    },
    identity,
    async validate() {
      await assertAdoptedSourceIdentity(input.source, identity(), input.signal)
    }
  }
}

// Windows file systems resolve bucket names without case, as the agents' own lookups do.
function isWorkspaceCwdBucket(agent: AgentType, filePath: string, cwd: string): boolean {
  const fold = (name: string) => (process.platform === 'win32' ? name.toLowerCase() : name)
  return (
    agent === 'claude' &&
    encodeClaudeProjectPaths(cwd).some((encoded) =>
      isClaudeProjectOwnBucketName(fold(basename(dirname(filePath))), fold(encoded))
    )
  )
}

async function readAdoptedOpenCodeIdentity(
  dbPath: string,
  source: AdoptedTranscriptSource,
  signal?: AbortSignal
): Promise<AdoptedSourceIdentity> {
  const metadata = await readOpenCodeTranscriptSignalViaWorker(
    { dbPath, sessionId: source.providerSessionId },
    signal
  )
  return { sessionId: metadata ? source.providerSessionId : null, cwd: metadata?.cwd ?? null }
}

export async function validateAdoptedOpenCodeSource(
  dbPath: string,
  source: AdoptedTranscriptSource,
  signal?: AbortSignal
): Promise<void> {
  await assertAdoptedSourceIdentity(
    source,
    await readAdoptedOpenCodeIdentity(dbPath, source, signal),
    signal
  )
}

// Agents record their folder in the opening records, so reading stops there; one record may hold
// a pasted image, so the bound matches the import's record limit.
const ADOPTED_FOLDER_HEAD_BYTES = 16 * 1024 * 1024

/** Whether create refuses a conversation saved in another folder. */
export function adoptionChecksFolder(agent: AgentType): boolean {
  return resolveNativeChatTranscriptAgent(agent) !== null
}

/** The folder an adopted conversation resumes in: the workspace, or the sub-folder it was saved in.
 *  Read from the transcript's opening records only; refuses another folder and leaves any other
 *  outcome, including which conversation the file holds, to the full import. */
type AdoptedTranscriptFolderInput = {
  agent: AgentType
  filePath: string
  source: AdoptedTranscriptSource
  signal?: AbortSignal
}

export async function resolveAdoptedTranscriptFolder(
  input: AdoptedTranscriptFolderInput
): Promise<string> {
  const { source } = input
  const transcriptAgent = resolveNativeChatTranscriptAgent(input.agent)
  try {
    let actual: { cwd: string | null } | null = null
    if (transcriptAgent === 'opencode') {
      actual = await readAdoptedOpenCodeIdentity(input.filePath, source, input.signal)
    } else if (transcriptAgent) {
      actual = await readAdoptedTranscriptHeadIdentity(input)
    }
    if (!actual?.cwd) {
      return source.workspaceCwd
    }
    const folder = await adoptedSourceFolder(source.workspaceCwd, actual.cwd, input.signal)
    if (folder === null) {
      throw otherFolderRefusal()
    }
    return folder
  } catch (error) {
    const refusal = isAgentSessionRefusalError(error) ? error.refusal : null
    if (refusal?.code === 'agent_session_identity_required' && refusal.details?.otherFolder) {
      throw error
    }
    return source.workspaceCwd
  }
}

async function readAdoptedTranscriptHeadIdentity(input: AdoptedTranscriptFolderInput) {
  const observer = adoptedTranscriptSourceObserver(input)
  const found = new AbortController()
  try {
    const raw = createReadStream(input.filePath, {
      end: ADOPTED_FOLDER_HEAD_BYTES - 1,
      signal: input.signal ? AbortSignal.any([input.signal, found.signal]) : found.signal
    })
    await decodeTranscriptStream(
      raw,
      input.filePath,
      0,
      (line) => {
        if (observer.observe(line)) {
          found.abort()
        }
        return null
      },
      false
    )
  } catch (error) {
    if (!found.signal.aborted || input.signal?.aborted) {
      throw error
    }
  }
  return observer.identity()
}
