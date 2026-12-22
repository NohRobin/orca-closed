import type { AiVaultAgent } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { noteAiVaultScanContentRead } from '../scan-lifecycle/ai-vault-scan-progress'
import {
  openTranscriptReadStream,
  readTranscriptSlice,
  wslGatedReadFile
} from '../../native-chat/transcript-filesystem/wsl-transcript-fs-access'
import {
  isZstdTranscriptPath,
  readZstdTranscriptSlice,
  zstdTranscriptStream
} from '../../native-chat/transcript-streaming/transcript-zstd-decompression'
import { CLAUDE_CWD_BUCKET_LAYOUT, type CwdBucketLayout } from './session-cwd-bucket-layouts'
import type {
  AiVaultScanOptions,
  FileWithMtime,
  SessionFileCandidate
} from '../session-scanner-types'
import { asRecord } from '../parsing/session-record-fields'
import { extractString } from '../../../shared/text/trimmed-string'
import { parseJsonObject } from '../parsing/session-json-object'
import { openCodeSessionCwd } from '../scanners/opencode/session-scanner-opencode-parser'

type HeadRecord = Record<string, unknown>

/** { cwd: null } settles absence; null means the read could not settle it. */
export type ScopeCwdRead = { cwd: string | null } | null

/** Scope selection uses cwd buckets, bounded reads, full parses, or no cwd, depending on the agent. */
export type SessionScopeCwdSource =
  | { kind: 'bucket'; layout: CwdBucketLayout }
  | {
      kind: 'read'
      readCwd: (candidate: SessionFileCandidate, signal?: AbortSignal) => Promise<ScopeCwdRead>
    }
  | { kind: 'parse' }
  | { kind: 'none' }

const PARSE: SessionScopeCwdSource = { kind: 'parse' }

async function readDocumentCwd(
  file: FileWithMtime,
  cwdOf: (content: string) => string | null,
  signal?: AbortSignal
): Promise<ScopeCwdRead> {
  const content = await settledRead(
    () => wslGatedReadFile(file.path, 'utf-8', 'scan', signal),
    signal
  )
  if (content === null) {
    return null
  }
  noteAiVaultScanContentRead(signal, Buffer.byteLength(content))
  try {
    return { cwd: cwdOf(content) }
  } catch {
    return null
  }
}

function jsonRecord(content: string): Record<string, unknown> | null {
  return asRecord(JSON.parse(content) as unknown)
}

export async function matchesScopeCwd(
  candidate: SessionFileCandidate,
  cwd: string | null,
  inScope: (cwd: string | null, filePath: string) => boolean,
  _signal?: AbortSignal
): Promise<boolean> {
  const filePath = candidate.file.path
  return inScope(cwd ?? null, filePath)
}

export const AI_VAULT_SCOPE_CWD_SOURCES: Record<AiVaultAgent, SessionScopeCwdSource> = {
  claude: { kind: 'bucket', layout: CLAUDE_CWD_BUCKET_LAYOUT },
  // Legacy session files; database rows (`<db>#<id>`) are already filtered by directory in SQL.
  opencode: {
    kind: 'read',
    readCwd: async ({ file }, signal) =>
      file.path.includes('#')
        ? null
        : readDocumentCwd(
            file,
            (content) => {
              const record = jsonRecord(content)
              return record ? openCodeSessionCwd(record) : null
            },
            signal
          )
  },
  opencode2: PARSE
}

/** Answer from scope sources alone, without the global recency pass (Workspace and Project). */
export function scopeOnlyScan(
  options: Pick<AiVaultScanOptions, 'scopePaths' | 'scopeOnly'>
): boolean {
  return options.scopeOnly === true && (options.scopePaths?.length ?? 0) > 0
}

export function scopeWalksAgentFiles(
  agent: AiVaultAgent,
  scopePaths: readonly string[] | undefined
): boolean {
  const kind = AI_VAULT_SCOPE_CWD_SOURCES[agent].kind
  return (scopePaths?.length ?? 0) > 0 && (kind === 'read' || kind === 'parse')
}

const HEAD_READ_BYTES = 8 * 1024
const HEAD_WIDENED_READ_BYTES = 64 * 1024

/** Null means unknown, requiring a full parse; it never proves the transcript is out of scope. */
export async function readTranscriptHeadCwd(
  file: FileWithMtime,
  source: { cwdOf: (record: HeadRecord) => unknown; firstReadBytes?: number },
  signal?: AbortSignal
): Promise<string | null> {
  const { cwdOf } = source
  let cwd: string | null = null
  const first = source.firstReadBytes ?? HEAD_READ_BYTES
  for (const length of first < HEAD_WIDENED_READ_BYTES
    ? [first, HEAD_WIDENED_READ_BYTES]
    : [first]) {
    let head: Buffer
    try {
      head = isZstdTranscriptPath(file.path)
        ? await readZstdTranscriptSlice(
            zstdTranscriptStream(openTranscriptReadStream(file.path, {}, 'scan', signal)),
            length
          )
        : await readTranscriptSlice(file.path, 0, length, 'scan', signal)
    } catch (error) {
      if (signal?.aborted) {
        throw error
      }
      return null
    }
    noteAiVaultScanContentRead(signal, head.length)
    const lines = head.toString('utf8').split(/\r?\n/)
    // A slice shorter than asked ended at EOF, so its last line is complete too.
    const complete = head.length < length ? lines : lines.slice(0, -1)
    cwd = firstHeadCwd(complete, cwdOf)
    if (cwd !== null || head.length < length) {
      break
    }
  }
  return cwd
}

function firstHeadCwd(
  lines: readonly string[],
  cwdOf: (record: HeadRecord) => unknown
): string | null {
  for (const line of lines) {
    const record = parseJsonObject(line)
    const cwd = record ? extractString(cwdOf(record)) : null
    if (cwd) {
      return cwd
    }
  }
  return null
}

async function settledRead<T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T | null> {
  try {
    return await read()
  } catch (error) {
    if (signal?.aborted) {
      throw error
    }
    return null
  }
}
