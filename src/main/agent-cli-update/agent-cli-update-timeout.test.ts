import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { findOwnAgentCli } = vi.hoisted(() => ({ findOwnAgentCli: vi.fn() }))

vi.mock('./agent-cli-own-install', () => ({ findOwnAgentCli }))
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-input-stamp', () => ({
  agentModelCatalogInputStamp: async () => 'launcher'
}))
vi.mock('../native-chat/agent-model-catalog/agent-model-catalog-store', () => ({
  agentModelCatalogStore: { expireLaunchScopes: () => {} }
}))
vi.mock('./agent-cli-latest-release', () => ({
  invalidateAgentCliReleaseCache: () => {},
  latestAgentCliRelease: async () => '2.0.0'
}))
vi.mock('./agent-cli-model-requirements', () => ({
  readSplitModelsNeedingCliUpdate: async () => ({ reachable: [], channelLagged: [] }),
  refreshModelRequirementsOnDemand: async () => ({ list: { models: [] }, changed: false })
}))

import { runAgentCliUpdate } from './agent-cli-update-service'
import { runAgentCliUpdater } from './agent-cli-updater-process'

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

let dir = ''
afterEach(() => {
  vi.useRealTimers()
  // A failed run must not leave the fake updater behind.
  try {
    readFileSync(join(dir, 'pids'), 'utf8')
      .trim()
      .split(' ')
      .forEach((pid) => alive(Number(pid)) && process.kill(Number(pid), 'SIGKILL'))
  } catch {
    // It never started.
  }
  rmSync(dir, { recursive: true, force: true })
})

describe('runAgentCliUpdate', () => {
  it('refuses to spawn external self-updaters and returns company-installer guidance immediately', async () => {
    dir = mkdtempSync(join(tmpdir(), 'agent-cli-update-timeout-'))
    const program = join(dir, 'claude')
    writeFileSync(program, '#!/bin/sh\necho "1.0.0"\n')
    chmodSync(program, 0o755)
    findOwnAgentCli.mockResolvedValue({
      program,
      realPath: program,
      env: { PATH: process.env.PATH ?? '' },
      command: 'claude',
      version: { prefixArgs: [], env: { PATH: process.env.PATH ?? '' } }
    })
    const result = await runAgentCliUpdate('claude', {})
    expect(result.ok).toBe(false)
    expect(result.ok ? '' : result.output).toContain('company-distributed installer')
  })

  it.skipIf(process.platform === 'win32')(
    'stops an updater without an idle stop at the hard limit it was given',
    async () => {
      dir = mkdtempSync(join(tmpdir(), 'agent-cli-update-timeout-'))
      const result = await runAgentCliUpdater({
        program: '/bin/sh',
        args: ['-c', `sleep 100000 & echo "$$ $!" > '${join(dir, 'pids')}'; wait`],
        cwd: dir,
        env: { PATH: process.env.PATH ?? '' },
        valid: () => true,
        onStart: () => {},
        idleStop: false,
        timeoutMs: 500
      })
      const [updater, child] = readFileSync(join(dir, 'pids'), 'utf8').trim().split(' ').map(Number)
      expect(result.timedOut).toBe(true)
      expect(result.stoppedBecause).toContain('without finishing')
      expect(alive(updater)).toBe(false)
      expect(alive(child)).toBe(false)
    },
    30_000
  )
})
