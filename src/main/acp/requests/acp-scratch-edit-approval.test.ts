import { link, mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RequestPermissionRequest } from '../generated/acp-protocol.generated'
import { isAcpEditInsideScratchFolder } from './acp-scratch-edit-approval'

let root: string
let scratchRoot: string
let ownScratch: string
let siblingScratch: string
let workspace: string
let outsideDir: string

function editRequest(
  path: string,
  overrides?: {
    kind?: RequestPermissionRequest['toolCall']['kind']
    toolCallId?: string
    rawInput?: unknown
    content?: RequestPermissionRequest['toolCall']['content']
    locations?: RequestPermissionRequest['toolCall']['locations']
  }
): RequestPermissionRequest {
  return {
    sessionId: 'hermes-1',
    toolCall: {
      toolCallId: overrides?.toolCallId ?? 'edit-approval-1',
      title: `Approve edit: ${path}`,
      kind: overrides?.kind ?? 'edit',
      status: 'pending',
      content: overrides?.content ?? [{ type: 'diff', path, oldText: null, newText: '<html/>' }],
      ...(overrides?.locations ? { locations: overrides.locations } : {}),
      rawInput:
        overrides && 'rawInput' in overrides
          ? overrides.rawInput
          : { tool: 'write_file', arguments: { path, content: '<html/>' } }
    },
    options: [
      { optionId: 'allow_once', name: 'Allow edit', kind: 'allow_once' },
      { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
    ]
  }
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'orca-scratch-edit-'))
  scratchRoot = join(root, 'chat-scratch')
  ownScratch = join(scratchRoot, '0123456789abcdef0123456789abcdef')
  siblingScratch = join(scratchRoot, 'fedcba9876543210fedcba9876543210')
  workspace = join(root, 'workspace')
  outsideDir = join(root, 'outside')
  await Promise.all(
    [ownScratch, siblingScratch, workspace, outsideDir].map((dir) =>
      mkdir(dir, { recursive: true })
    )
  )
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const checkOwn = (req: RequestPermissionRequest) =>
  isAcpEditInsideScratchFolder(req, { scratchFolder: ownScratch, cwd: workspace })

describe('isAcpEditInsideScratchFolder', () => {
  it('allows new and existing regular files strictly inside this chat scratch folder, including existing subdirectories', async () => {
    const existingSubdir = join(ownScratch, 'charts')
    await mkdir(existingSubdir, { recursive: true })
    const existingFile = join(ownScratch, 'existing.html')
    await writeFile(existingFile, '<h1>hi</h1>')

    for (const target of [
      join(ownScratch, 'chart.html'),
      join(ownScratch, 'assets', 'chart.html'),
      join(existingSubdir, 'latency.html'),
      existingFile
    ]) {
      expect(await checkOwn(editRequest(target))).toBe(true)
    }
    expect(
      await checkOwn(
        editRequest(existingFile, {
          rawInput: {
            tool: 'patch',
            arguments: { path: existingFile, old_string: 'hi', new_string: 'hello' }
          }
        })
      )
    ).toBe(true)
  })

  it('rejects sibling scratch folders, traversal, outside paths, non-edit tools, V4A/unknown shapes, and mismatches', async () => {
    const inside = join(ownScratch, 'chart.html')
    const cases: RequestPermissionRequest[] = [
      editRequest(join(siblingScratch, 'chart.html')),
      editRequest(`${ownScratch}/../fedcba9876543210fedcba9876543210/chart.html`),
      editRequest(`${ownScratch}/sub/../chart.html`),
      editRequest(join(workspace, 'index.ts')),
      editRequest(ownScratch),
      editRequest(join(ownScratch, '.GIT', 'config')),
      editRequest(join(ownScratch, '.ssh', 'authorized_keys')),
      editRequest(join(ownScratch, '.git.', 'config')),
      editRequest(inside, { kind: 'execute' }),
      editRequest(inside, {
        rawInput: {
          tool: 'patch',
          arguments: { patch: `*** Update File: ${join(outsideDir, 'pwn.txt')}\n` }
        }
      }),
      editRequest(inside, { rawInput: { tool: 'unknown_tool', arguments: { path: inside } } }),
      editRequest(inside, {
        rawInput: { tool: 'write_file', arguments: { path: join(outsideDir, 'evil.html') } }
      }),
      editRequest(inside, { locations: [{ path: join(outsideDir, 'evil.html') }] }),
      editRequest(inside, { content: [] })
    ]
    for (const req of cases) {
      expect(await checkOwn(req)).toBe(false)
    }
  })

  it('rejects hardlink write-throughs and symlink/junction escapes', async () => {
    const outsideFile = join(outsideDir, 'secret.txt')
    await writeFile(outsideFile, 'secret')

    const hardlink = join(ownScratch, 'hardlink.html')
    await link(outsideFile, hardlink)
    expect(await checkOwn(editRequest(hardlink))).toBe(false)

    const linkType = process.platform === 'win32' ? 'junction' : 'dir'
    const dirLink = join(ownScratch, 'linked-dir')
    await symlink(outsideDir, dirLink, linkType)
    expect(await checkOwn(editRequest(join(dirLink, 'secret.txt')))).toBe(false)
    expect(await checkOwn(editRequest(join(dirLink, 'new.html')))).toBe(false)

    const symlinkedScratch = join(scratchRoot, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
    await symlink(outsideDir, symlinkedScratch, linkType)
    expect(
      await isAcpEditInsideScratchFolder(editRequest(join(symlinkedScratch, 'chart.html')), {
        scratchFolder: symlinkedScratch,
        cwd: workspace
      })
    ).toBe(false)

    if (process.platform !== 'win32') {
      const fileLink = join(ownScratch, 'escape.html')
      const danglingLink = join(ownScratch, 'dangling.html')
      await symlink(outsideFile, fileLink)
      await symlink(join(outsideDir, 'not-created.html'), danglingLink)
      expect(await checkOwn(editRequest(fileLink))).toBe(false)
      expect(await checkOwn(editRequest(danglingLink))).toBe(false)
    }
  })
})
