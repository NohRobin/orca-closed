import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { failurePrompt, qualitySummary } from '../../shared/project-tools'
import { closeProject, projectRequest } from './runner'

const roots: string[] = []
const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  await Promise.all(roots.map((root) => closeProject(root)))
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()))
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function project(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'orca-sample-'))
  roots.push(root)
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, name)), { recursive: true })
    await writeFile(join(root, name), text)
  }
  return root
}

const inspect = (root: string) => projectRequest(root, { action: 'inspect', worktreeId: root })

async function run(root: string, names: string[]) {
  const { revision } = await inspect(root)
  return projectRequest(root, { action: 'run', worktreeId: root, names, revision, approve: true })
}

// npm and Node start several times here; a cold Windows runner needs more than the default.
it('excludes scripts whose relative Node entry is missing and never reports them as failures', async () => {
  const root = await project({
    'package.json': JSON.stringify({
      scripts: {
        dev: 'node scripts/preflight.mjs && cross-env MODE=local vite',
        build: 'cross-env MODE=local node ./scripts/build.mjs',
        report: 'node "scripts/report.mjs"',
        e2e: 'node scripts/present.mjs',
        lint: 'node -e "process.exit(3)"',
        'jex:audit': 'node scripts/audit.mjs',
        'type-check': 'node --version'
      }
    }),
    'scripts/present.mjs': ''
  })
  const { commands } = await inspect(root)
  const blocked = Object.fromEntries(commands.map((c) => [c.name, c.blocked]))
  expect(blocked).toEqual({
    dev: '실행 파일 없음: scripts/preflight.mjs',
    build: '실행 파일 없음: ./scripts/build.mjs',
    report: '실행 파일 없음: scripts/report.mjs',
    e2e: undefined,
    lint: undefined,
    'jex:audit': '실행 파일 없음: scripts/audit.mjs',
    'type-check': undefined
  })
  await expect(run(root, ['jex:audit'])).rejects.toThrow('허용되지 않은')

  const view = await run(root, ['lint', 'type-check'])
  await vi.waitFor(() => expect(view.runs.lint?.status).toBe('failed'), 20_000)
  await vi.waitFor(() => expect(view.runs['type-check']?.status).toBe('passed'), 20_000)
  expect(qualitySummary(view)).toEqual([
    { name: 'type-check', status: '성공', reason: undefined },
    { name: 'lint', status: '실패', reason: undefined },
    { name: 'format', status: '미실행', reason: '스크립트 없음' },
    { name: 'i18n:check', status: '미실행', reason: '스크립트 없음' },
    { name: 'jex:audit', status: '미실행', reason: '실행 파일 없음: scripts/audit.mjs' },
    { name: 'test:affected', status: '미실행', reason: '스크립트 없음' }
  ])
  const prompt = failurePrompt(view, 'lint', view.runs.lint!.log)
  expect(prompt).toContain('lint — 실패\n')
  expect(prompt).toContain('jex:audit — 미실행 (실행 파일 없음: scripts/audit.mjs)\n')

  await writeFile(join(root, 'scripts/audit.mjs'), '')
  const restored = await inspect(root)
  expect(restored.commands.find((c) => c.name === 'jex:audit')?.blocked).toBeUndefined()
  expect(restored.trusted).toBe(false)
}, 45_000)

it('rejects a profile that would bind a server outside loopback', async () => {
  const root = await project({
    'package.json': JSON.stringify({ scripts: { dev: 'vite' } }),
    '.orca/dev.json': JSON.stringify({ server: { host: '0.0.0.0' } })
  })
  await expect(inspect(root)).rejects.toThrow()
})

// Answers 404 until its `ready` file exists, as a server does before its first compile.
const SERVER = `
const { existsSync } = require('node:fs')
const { createServer } = require('node:http')
const arg = (name) => process.argv[process.argv.indexOf(name) + 1]
createServer((_, response) => {
  response.statusCode = existsSync('ready') ? 200 : 404
  response.end()
}).listen(Number(arg('--port')), arg('--host'))
`

async function viteProject(start: number) {
  const root = await project({
    'package.json': JSON.stringify({ scripts: { dev: 'cross-env MODE=local vite' } }),
    '.orca/dev.json': JSON.stringify({ server: { host: 'localhost', dev: start } }),
    'server.cjs': SERVER,
    'node_modules/.bin/cross-env': '#!/bin/sh\nexec node server.cjs "$@"\n',
    'node_modules/.bin/cross-env.cmd': '@node server.cjs %*\r\n'
  })
  await chmod(join(root, 'node_modules/.bin/cross-env'), 0o755)
  return root
}

// Two npm-launched servers must start and be probed; a cold Windows runner needs more than the default.
it('gives two workspaces separate localhost ports past an occupied one, ready only on success', async () => {
  // A wildcard listener does not stop a loopback bind on every OS, but the port is still taken.
  const occupied = createServer((_, response) => response.end())
  await new Promise<void>((resolve) => occupied.listen(0, resolve))
  cleanups.push(() => new Promise((resolve) => occupied.close(() => resolve())))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a listening TCP server returns AddressInfo.
  const start = (occupied.address() as AddressInfo).port

  const [first, second] = await Promise.all([viteProject(start), viteProject(start)])
  const [a, b] = await Promise.all([run(first, ['dev']), run(second, ['dev'])])
  await vi.waitFor(() => {
    expect(a.runs.dev?.ready).toBe(false)
    expect(b.runs.dev?.ready).toBe(false)
  }, 20_000)
  const ports = [a.runs.dev!.port!, b.runs.dev!.port!]
  expect(new Set([start, ...ports]).size).toBe(3)
  expect([a.runs.dev!.host, b.runs.dev!.host]).toEqual(['localhost', 'localhost'])
  await vi.waitFor(async () => {
    expect((await fetch(`http://localhost:${ports[0]}/`)).status).toBe(404)
  }, 20_000)
  expect(a.runs.dev!.ready).toBe(false)

  await writeFile(join(first, 'ready'), '')
  await vi.waitFor(() => expect(a.runs.dev?.ready).toBe(true), 20_000)
  expect(b.runs.dev?.ready).toBe(false)
}, 60_000)
