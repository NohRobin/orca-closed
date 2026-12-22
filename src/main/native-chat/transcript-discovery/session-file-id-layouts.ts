import { win32 } from 'node:path'
import { isClaudeProjectBucketDirectory } from '../../ai-vault/scanners/claude/claude-project-dir-encoding'

export type SessionIdLookupAgent = 'claude'

export type SessionFileIdLayout = {
  fileMatchesId: (path: string, sessionId: string) => boolean
  /** depth 0 is a direct root child; false prunes this directory. */
  directoryPredicate?: (name: string, depth: number, wanted: (id: string) => boolean) => boolean
}

export const SESSION_FILE_ID_LAYOUTS: Record<SessionIdLookupAgent, SessionFileIdLayout> = {
  claude: {
    fileMatchesId: (path, id) => win32.basename(path) === `${id}.jsonl`,
    directoryPredicate: isClaudeProjectBucketDirectory
  }
}
