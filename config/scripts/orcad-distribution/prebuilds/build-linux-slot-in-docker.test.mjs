import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'

const script = resolve(import.meta.dirname, 'build-linux-slot-in-docker.sh')
let folder

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'orca-slot-docker-'))
  // Refuses the subcommand named by FAIL, and answers a new container's id otherwise.
  writeFileSync(
    join(folder, 'docker'),
    '#!/bin/sh\necho "$@" >> "$CALLS"\n[ "$1" = "$FAIL" ] && exit 125\n' +
      'case "$1" in create|run) echo made-by-this-run ;; esac\n',
    { mode: 0o755 }
  )
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

function removedWhenFailing(...subcommands) {
  const calls = join(folder, 'calls')
  for (const FAIL of subcommands) {
    const { status } = spawnSync('bash', [script, 'x64', join(folder, 'out')], {
      env: {
        ...process.env,
        PATH: `${folder}${delimiter}${process.env.PATH}`,
        ORCA_SLOT_CONTAINER_NAME: 'someone-elses',
        CALLS: calls,
        FAIL
      }
    })
    expect(status).not.toBe(0)
  }
  expect(existsSync(calls)).toBe(true)
  return readFileSync(calls, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('rm '))
}

it.skipIf(process.platform === 'win32')('removes only the container this run made', () => {
  expect(removedWhenFailing('create', 'run')).not.toContain('rm -f someone-elses')
  rmSync(join(folder, 'calls'))
  expect(removedWhenFailing('exec')).toEqual(['rm -f made-by-this-run'])
})
