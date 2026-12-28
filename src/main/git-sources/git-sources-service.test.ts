// Real Git over HTTP, real skill installs, in a throwaway home: what a refresh and an approval may
// change on a computer, and what they must leave alone.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { GitSourceItem, GitSourceView } from '../../shared/git-sources/git-sources'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { initOrcaProfilePaths } from '../orca-profiles/profile-storage-paths'
import { LazyRuntimeSkillCommands } from '../runtime/integrations/skill/lazy-runtime-skill-commands'
import { startGitHttpTestServer, type GitHttpTestServer } from './git-http-test-server'
import {
  addGitSource,
  applyGitSourceItems,
  listGitSources,
  refreshGitSource,
  removeGitSource,
  reviewGitSourceItem
} from './git-sources-service'

const base = mkdtempSync(join(tmpdir(), 'orca-git-sources-'))
const home = join(base, 'home')
const userData = join(base, 'user-data')
const work = join(base, 'work')
const bare = join(base, 'served', 'team', 'agents.git')
const shared = (name: string, file = 'SKILL.md'): string =>
  join(home, '.agents', 'skills', name, file)

const runtime = new LazyRuntimeSkillCommands({
  getRuntimeId: () => 'test-runtime',
  getUserDataPath: () => userData,
  isPackaged: () => false,
  getSettings: () => ({}),
  listRepos: () => [],
  listFolderWorkspaces: () => [],
  listResolvedWorktrees: async () => [],
  showManagedWorktree: async () => {
    throw new Error('unused')
  },
  skillTransactionRecovery: Promise.resolve()
})

let server: GitHttpTestServer

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function writeWork(path: string, text: string): void {
  mkdirSync(dirname(join(work, path)), { recursive: true })
  writeFileSync(join(work, path), text)
}

const skillText = (name: string, body: string): string =>
  `---\nname: ${name}\ndescription: ${name} description\n---\n${body}\n`

function publish(): void {
  git('add', '-A')
  git('commit', '--quiet', '--allow-empty', '-m', 'change')
  git('push', '--quiet', '--force', bare, 'HEAD:main')
}

const add = (): Promise<GitSourceView> =>
  addGitSource(runtime, { url: `${server.url}/team/agents.git`, ref: '', parts: { skills: true } })

const summary = ({ items }: GitSourceView): string[] =>
  items.map(({ name, change, reason }) => [name, change, reason].filter(Boolean).join(' '))

const applyAll = (
  source: GitSourceView,
  items: readonly GitSourceItem[] = source.items.filter(({ change }) =>
    ['add', 'update', 'remove'].includes(change)
  )
): Promise<GitSourceView> =>
  applyGitSourceItems(
    runtime,
    source.id,
    items.map(({ kind, name, token }) => ({ kind, name, token }))
  )

const outcomes = (source: GitSourceView): string[] =>
  (source.lastApply?.results ?? []).map(({ name, outcome, reason, detail }) =>
    [name, outcome, reason, detail].filter(Boolean).join(' ')
  )

beforeAll(async () => {
  setAppEnvironment({ getPath: () => userData } as unknown as Parameters<
    typeof setAppEnvironment
  >[0])
  initOrcaProfilePaths()
  for (const [name, value] of Object.entries({
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    // The computer's own credential helper must neither answer nor keep the test's login.
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid'
  })) {
    vi.stubEnv(name, value)
  }
  vi.stubEnv('CLAUDE_CONFIG_DIR', undefined)
  server = await startGitHttpTestServer(join(base, 'served'))
})

afterAll(async () => {
  await server.close()
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

beforeEach(() => {
  for (const folder of [home, userData, work, join(base, 'served')]) {
    rmSync(folder, { recursive: true, force: true })
  }
  mkdirSync(home, { recursive: true })
  mkdirSync(work, { recursive: true })
  mkdirSync(bare, { recursive: true })
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', bare])
  git('init', '--quiet', '--initial-branch=main')
  writeWork('README.md', 'team')
  writeWork('skills/review/SKILL.md', skillText('review', 'one'))
  writeWork('skills/review/scripts/run.sh', '#!/bin/sh\necho one\n')
  writeWork('skills/notes/SKILL.md', skillText('notes', 'one'))
  publish()
})

afterEach(async () => {
  server.credential = null
  server.redirect = null
  for (const { id } of await listGitSources(runtime)) {
    await removeGitSource(runtime, id)
  }
})

it('installs, updates and removes only what was approved', async () => {
  const added = await add()
  expect(summary(added)).toEqual(['notes add', 'review add'])
  expect(existsSync(shared('review'))).toBe(false)

  const installed = await applyAll(added)
  expect(outcomes(installed)).toEqual(['notes added', 'review added'])
  expect(summary(installed)).toEqual(['notes current', 'review current'])
  expect(readFileSync(shared('review'), 'utf8')).toContain('one')
  expect(readFileSync(join(home, '.claude', 'skills', 'review', 'SKILL.md'), 'utf8')).toContain(
    'one'
  )

  writeWork('skills/review/SKILL.md', skillText('review', 'two'))
  rmSync(join(work, 'skills/notes'), { recursive: true })
  publish()
  const refreshed = await refreshGitSource(runtime, added.id)
  expect(summary(refreshed)).toEqual(['notes remove', 'review update'])
  expect(readFileSync(shared('review'), 'utf8')).toContain('one')
  const review = await reviewGitSourceItem(runtime, { id: added.id, kind: 'skill', name: 'review' })
  expect(review.files.map(({ path, status }) => `${path} ${status}`)).toEqual(['SKILL.md changed'])
  expect(review.files[0]!.lines!.filter(({ type }) => type !== 'context')).toEqual([
    { type: 'removed', text: 'one' },
    { type: 'added', text: 'two' }
  ])

  const applied = await applyAll(refreshed)
  expect(outcomes(applied)).toEqual(['notes removed', 'review updated'])
  expect(existsSync(shared('notes'))).toBe(false)
  expect(existsSync(join(home, '.claude', 'skills', 'notes'))).toBe(false)
  expect(readFileSync(shared('review'), 'utf8')).toContain('two')
})

it('refuses an approval of content that changed after the review', async () => {
  const seen = await add()
  writeWork('skills/review/SKILL.md', skillText('review', 'swapped'))
  publish()
  await refreshGitSource(runtime, seen.id)
  const applied = await applyAll(seen)
  expect(outcomes(applied)).toEqual(['notes added', 'review skipped stale'])
  expect(existsSync(shared('review'))).toBe(false)
})

it("leaves the user's own and edited skills alone", async () => {
  const own = join(home, '.claude', 'skills', 'review')
  mkdirSync(own, { recursive: true })
  writeFileSync(join(own, 'SKILL.md'), 'mine')
  const installed = await applyAll(await add())
  expect(summary(installed)).toEqual(['notes current', 'review skipped name-taken'])

  writeFileSync(shared('notes'), skillText('notes', 'my edit'))
  writeWork('skills/notes/SKILL.md', skillText('notes', 'two'))
  publish()
  const refreshed = await refreshGitSource(runtime, installed.id)
  expect(summary(refreshed)).toEqual(['notes skipped edited', 'review skipped name-taken'])
  expect(outcomes(await applyAll(refreshed, refreshed.items))).toEqual([
    'notes skipped stale',
    'review skipped stale'
  ])

  await removeGitSource(runtime, installed.id)
  expect(readFileSync(shared('notes'), 'utf8')).toContain('my edit')
  expect(readFileSync(join(own, 'SKILL.md'), 'utf8')).toBe('mine')
})

it('does not take over an identical skill the user already had', async () => {
  mkdirSync(dirname(shared('notes')), { recursive: true })
  writeFileSync(shared('notes'), skillText('notes', 'one'))
  const source = await add()
  expect(summary(source)).toEqual(['notes skipped name-taken', 'review add'])
  await removeGitSource(runtime, source.id)
  expect(existsSync(shared('notes'))).toBe(true)
})

it('keeps the last copy usable when a refresh fails', async () => {
  const added = await add()
  await applyGitSourceItems(runtime, added.id, [
    {
      kind: 'skill',
      name: 'review',
      token: added.items.find(({ name }) => name === 'review')!.token
    }
  ])
  rmSync(bare, { recursive: true })
  const failed = await refreshGitSource(runtime, added.id)
  expect(failed.repository.error?.code).toBe('access')
  expect(failed.repository.commit).toBe(added.repository.commit)
  expect(summary(failed)).toEqual(['notes add', 'review current'])
  expect(outcomes(await applyAll(failed))).toEqual(['notes added'])
})

it('uses a stored Git login over HTTP and keeps it out of errors', async () => {
  server.credential = 'robot:s3cret-pass'
  await expect(add()).rejects.toMatchObject({ code: 'access' })
  const { host } = new URL(server.url)
  writeFileSync(join(home, '.gitconfig'), '[credential]\n\thelper = store\n')
  writeFileSync(join(home, '.git-credentials'), `http://robot:wrong-pass@${host}\n`)
  const refused = await add().catch((error: Error & { code: string }) => error)
  expect(refused).toMatchObject({ code: 'access' })
  expect(String((refused as Error).message)).not.toContain('wrong-pass')
  writeFileSync(join(home, '.git-credentials'), `http://robot:s3cret-pass@${host}\n`)
  const added = await add()
  expect(summary(added)).toEqual(['notes add', 'review add'])
  expect(readFileSync(join(userData, 'git-sources', 'sources.json'), 'utf8')).not.toContain(
    's3cret'
  )
})

it('never follows a redirect', async () => {
  const other = await startGitHttpTestServer(join(base, 'served'))
  server.redirect = other.url
  await expect(add()).rejects.toMatchObject({ code: expect.stringMatching(/access|failed/) })
  await other.close()
})

it('refuses an unsafe skill without losing the others', async () => {
  writeWork('skills/mismatch/SKILL.md', skillText('other', 'x'))
  writeWork('skills/bare/SKILL.md', 'no metadata')
  writeWork('skills/empty/notes.md', 'x')
  writeWork('skills/large/SKILL.md', skillText('large', 'x'))
  writeWork('skills/large/data.bin', 'x'.repeat(4 * 1024 * 1024 + 1))
  writeWork('skills/crlf/SKILL.md', skillText('crlf', 'windows').replaceAll('\n', '\r\n'))
  if (process.platform !== 'win32') {
    writeWork('skills/linked/SKILL.md', skillText('linked', 'x'))
    symlinkSync('/etc/hosts', join(work, 'skills/linked/hosts'))
    writeWork('skills/devices/SKILL.md', skillText('devices', 'x'))
    writeWork('skills/devices/aux.md', 'x')
    writeWork('skills/Upper/SKILL.md', skillText('Upper', 'x'))
  }
  publish()
  const source = await add()
  expect(summary(source)).toEqual([
    ...(process.platform === 'win32' ? [] : ['Upper invalid bad-name']),
    'bare invalid no-metadata',
    'crlf add',
    ...(process.platform === 'win32' ? [] : ['devices invalid unsafe-path']),
    'empty invalid no-skill-file',
    'large invalid too-large',
    ...(process.platform === 'win32' ? [] : ['linked invalid link']),
    'mismatch invalid name-mismatch',
    'notes add',
    'review add'
  ])
  expect(summary(await applyAll(source))).toContain('crlf current')
})

it('reports unreadable state instead of starting over', async () => {
  await add()
  const file = join(userData, 'git-sources', 'sources.json')
  const saved = readFileSync(file, 'utf8')
  writeFileSync(file, saved.slice(0, 20))
  await expect(listGitSources(runtime)).rejects.toMatchObject({ code: 'state-unreadable' })
  await expect(add()).rejects.toMatchObject({ code: 'state-unreadable' })
  expect(readFileSync(file, 'utf8')).toBe(saved.slice(0, 20))
  writeFileSync(file, saved)
})
