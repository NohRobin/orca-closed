import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { closeProject, projectRequest } from './runner'

it('rejects a stale approval before starting a changed script or profile', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-project-'))
  try {
    const file = join(root, 'package.json')
    await writeFile(file, JSON.stringify({ scripts: { lint: 'node --version' } }))
    const { revision } = await projectRequest(root, { action: 'inspect', worktreeId: root })
    const run = () =>
      projectRequest(root, {
        action: 'run',
        worktreeId: root,
        revision,
        approve: true,
        names: ['lint']
      })
    await writeFile(file, JSON.stringify({ scripts: { lint: 'node --help' } }))
    await expect(run()).rejects.toThrow('승인')
    await writeFile(file, JSON.stringify({ scripts: { lint: 'node --version' } }))
    await mkdir(join(root, '.orca'))
    await writeFile(join(root, '.orca', 'dev.json'), '{"groups":{"custom":["lint"]}}')
    await expect(run()).rejects.toThrow('승인')
    expect((await projectRequest(root, { action: 'status', worktreeId: root })).runs).toEqual({})
  } finally {
    await closeProject(root)
    await rm(root, { recursive: true, force: true })
  }
})
