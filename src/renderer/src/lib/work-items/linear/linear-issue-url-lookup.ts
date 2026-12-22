import type { LinearIssue } from '../removed-work-item-types'

export async function lookupLinearIssueUrl(_args: Record<string, unknown>): Promise<{
  status: 'not-found' | 'found' | 'error'
  issue: LinearIssue | null
  workspaceId?: string | null
  workspaceName?: string | null
}> {
  return { status: 'not-found', issue: null }
}
