import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as NodeRuntimePin from '../../shared/node-runtime/node-runtime-pin'

const ARCHIVE_BYTES = 'pinned node archive'

vi.mock('../../shared/node-runtime/node-runtime-pin', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeRuntimePin>()
  return {
    ...actual,
    pinnedNodeRuntimeAsset: (target: NodeRuntimePin.NodeRuntimeTarget) => ({
      ...actual.pinnedNodeRuntimeAsset(target),
      archiveSha256: createHash('sha256').update('pinned node archive').digest('hex')
    })
  }
})

import {
  materializeNodeRuntimeArchive,
  nodeRuntimeArchiveCachePath
} from './pinned-runtime-materializer'

// No mirror is configured in these tests, as on a new closed-network computer.
let root: string
let cacheRoot: string

beforeEach(() => {
  vi.stubEnv('NODEJS_ORG_MIRROR', '')
  vi.stubEnv('NVM_NODEJS_ORG_MIRROR', '')
  root = mkdtempSync(join(tmpdir(), 'orca-node-archive-'))
  cacheRoot = join(root, 'cache')
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it('uses the archive an administrator copied to the path the error names', async () => {
  const offlinePath = nodeRuntimeArchiveCachePath('linux-x64-glibc', cacheRoot)
  await expect(materializeNodeRuntimeArchive('linux-x64-glibc', cacheRoot, {})).rejects.toThrow(
    `copy it to ${offlinePath}`
  )
  writeFileSync(offlinePath, ARCHIVE_BYTES)

  await expect(materializeNodeRuntimeArchive('linux-x64-glibc', cacheRoot, {})).resolves.toBe(
    offlinePath
  )
})

it('installs from the shipped archive only when it matches the pin', async () => {
  const bundledArchive = join(root, 'shipped.tar.gz')
  mkdirSync(cacheRoot)
  writeFileSync(bundledArchive, 'tampered')
  await expect(
    materializeNodeRuntimeArchive('linux-x64-glibc', cacheRoot, { bundledArchive })
  ).rejects.toThrow('public Node.js downloads are disabled')

  writeFileSync(bundledArchive, ARCHIVE_BYTES)
  const path = await materializeNodeRuntimeArchive('linux-x64-glibc', cacheRoot, { bundledArchive })
  expect(readFileSync(path, 'utf8')).toBe(ARCHIVE_BYTES)
})
