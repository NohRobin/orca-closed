import { createReadStream } from 'node:fs'
import { decodeClaudeTranscriptLine } from '../../transcript-decoding/transcript-line-decoders-claude'
import { decodeTranscriptStream } from '../../transcript-streaming/transcript-stream-lines'

export const MAX_LEGACY_IMPORT_RECORD_BYTES = 16 * 1024 * 1024

export async function readLegacyImportTranscript(
  filePath: string,
  visit: (line: string, fallbackId: string) => null
): Promise<{ consumedBytes: number }> {
  return decodeTranscriptStream(
    createReadStream(filePath),
    filePath,
    0,
    visit,
    true,
    MAX_LEGACY_IMPORT_RECORD_BYTES
  )
}

export const TRANSCRIPT_DECODERS = {
  claude: decodeClaudeTranscriptLine
} as const
