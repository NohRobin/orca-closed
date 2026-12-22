import { expect, it } from 'vitest'
import { resolveAiVaultSessionResumeInChatEligibility } from './ai-vault-session-resume-in-chat'

it.each([
  { cwd: '/Users/me', available: true },
  // Session History lists a conversation saved in a sub-folder under the workspace, so Chat opens it.
  { cwd: '/Users/me/Downloads/projects/app', available: true },
  { cwd: '/Users/other/app', available: false }
])(
  'offers Chat for an OpenCode 2 conversation saved in %j of the workspace',
  ({ cwd, available }) => {
    expect(
      resolveAiVaultSessionResumeInChatEligibility({
        session: {
          agent: 'opencode2',
          cwd,
          filePath: '/Users/me/.local/share/opencode/opencode.db',
          executionHostId: 'local',
          messageCount: 2,
          previewMessages: []
        },
        targetWorkspaceId: 'folder-home',
        targetWorkspacePath: '/Users/me',
        structuredRouteAvailable: true
      })
    ).toEqual(
      available
        ? { available: true, workspaceId: 'folder-home' }
        : { available: false, reason: 'workspace' }
    )
  }
)
