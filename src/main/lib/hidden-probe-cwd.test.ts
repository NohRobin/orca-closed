import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as actualFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const realpathSyncSpy = vi.hoisted(() => vi.fn())

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof actualFs>()
  realpathSyncSpy.mockImplementation((...args: Parameters<typeof actual.realpathSync>) =>
    actual.realpathSync(...args)
  )
  return {
    ...actual,
    realpathSync: realpathSyncSpy
  }
})

import {
  invalidateHiddenProbeCwd,
  recoverHiddenProbeCwd,
  resolveHiddenProbeCwd
} from './hidden-probe-cwd'
import { runAgentModelCatalogListing } from '../native-chat/agent-model-catalog/agent-model-catalog-probe-runner'

describe('hidden-probe-cwd cache and recovery', () => {
  let tempDir: string
  let previousUserDataPath: string | undefined

  beforeEach(() => {
    previousUserDataPath = process.env.ORCA_USER_DATA_PATH
    tempDir = actualFs.mkdtempSync(join(tmpdir(), 'orca-hidden-probe-cwd-test-'))
    invalidateHiddenProbeCwd()
  })

  afterEach(() => {
    invalidateHiddenProbeCwd()
    if (previousUserDataPath === undefined) {
      delete process.env.ORCA_USER_DATA_PATH
    } else {
      process.env.ORCA_USER_DATA_PATH = previousUserDataPath
    }
    actualFs.rmSync(tempDir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it('recovers and succeeds in runAgentModelCatalogListing after the cached folder is deleted', async () => {
    const root = join(tempDir, 'catalog-recovery')
    const cwd = resolveHiddenProbeCwd({ userDataPath: root })
    actualFs.rmSync(cwd, { recursive: true, force: true })

    const output = await runAgentModelCatalogListing(
      {
        command: process.execPath,
        args: ['-e', 'process.stdout.write("catalog-ok")'],
        cwd
      },
      { site: 'hidden-probe-cwd-test', timeoutMs: 10_000 }
    )

    expect(output).toBe('catalog-ok')
    expect(actualFs.existsSync(cwd)).toBe(true)
  })

  it('shares in-flight recovery across concurrent probes and skips recovery when folder exists', async () => {
    const root = join(tempDir, 'concurrent-recovery')
    const cwd = resolveHiddenProbeCwd({ userDataPath: root })
    const enoent = Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' })

    expect(await recoverHiddenProbeCwd(cwd, enoent)).toBeNull()

    actualFs.rmSync(cwd, { recursive: true, force: true })
    const [first, second] = await Promise.all([
      recoverHiddenProbeCwd(cwd, enoent),
      recoverHiddenProbeCwd(cwd, enoent)
    ])
    expect(first).toBe(cwd)
    expect(second).toBe(cwd)
    expect(actualFs.existsSync(cwd)).toBe(true)
  })

  it('surfaces the underlying error when async recovery cannot recreate the folder', async () => {
    const root = join(tempDir, 'recovery-failure')
    const cwd = resolveHiddenProbeCwd({ userDataPath: root })
    actualFs.rmSync(cwd, { recursive: true, force: true })
    // Blocking the folder path with a regular file forces async mkdir to fail with EEXIST/ENOTDIR.
    actualFs.writeFileSync(cwd, 'not-a-directory')

    const enoent = Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' })
    await expect(recoverHiddenProbeCwd(cwd, enoent)).rejects.toThrow(/EEXIST|ENOTDIR/)
  })

  it('rejects root-like paths without caching, including after invalidation', () => {
    const root = join(tempDir, 'unsafe-root')

    realpathSyncSpy.mockReturnValueOnce('/')
    expect(() => resolveHiddenProbeCwd({ userDataPath: root })).toThrow(
      'Hidden probe cwd is not a safe directory: /'
    )

    realpathSyncSpy.mockReturnValueOnce('C:\\')
    expect(() => resolveHiddenProbeCwd({ userDataPath: root })).toThrow(
      'Hidden probe cwd is not a safe directory: C:\\'
    )

    const valid = resolveHiddenProbeCwd({ userDataPath: root })
    expect(valid).toContain('rate-limit-pty-cwd')

    invalidateHiddenProbeCwd({ userDataPath: root })
    realpathSyncSpy.mockReturnValueOnce('/')
    expect(() => resolveHiddenProbeCwd({ userDataPath: root })).toThrow(
      'Hidden probe cwd is not a safe directory: /'
    )
  })
})
