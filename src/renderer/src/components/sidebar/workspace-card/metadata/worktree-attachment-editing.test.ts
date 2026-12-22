import { expect, it } from 'vitest'
import { parseWorkspaceAttachmentInput } from './worktree-attachment-editing'

it('keeps the Gitea review URL and rejects embedded credentials', () => {
  const url = 'https://git.example.org/team/project/pulls/12/files'
  expect(parseWorkspaceAttachmentInput(url, 'gitea-pr')).toEqual({
    provider: 'gitea',
    type: 'pr',
    number: 12,
    url
  })
  expect(
    parseWorkspaceAttachmentInput(
      'https://user:secret@git.example.org/team/project/pulls/12',
      'gitea-pr'
    )
  ).toBeNull()
})
