import { findClaudeSessionFile } from './session-file-resolver-claude-probe'
import type { SessionIdLookupAgent } from './session-file-id-layouts'

export type HostSessionLookupOptions = {
  cwd?: string
  signal?: AbortSignal
  strictErrors?: boolean
  assertCurrent?: () => void
}

export async function findHostSessionFile(
  _agent: SessionIdLookupAgent,
  root: string,
  sessionId: string,
  options: HostSessionLookupOptions
): Promise<string | null> {
  return findClaudeSessionFile(root, sessionId, options)
}
