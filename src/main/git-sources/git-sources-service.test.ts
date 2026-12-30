// Real Git over HTTP, real skill installs, in a throwaway home: what a refresh and an approval may
// change on a computer, and what they must leave alone.
import { execFileSync, spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { GitSourceItem, GitSourceView } from '../../shared/git-sources/git-sources'
import {
  listGitWikis,
  readGitWikiImage,
  readGitWikiPage,
  readGitWikiPageView,
  searchGitWikis
} from './git-wiki-reader'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { initOrcaProfilePaths } from '../orca-profiles/profile-storage-paths'
import { botToolCredentialSource } from '../bots/tool-oauth/bot-tool-credential-source'
import {
  ENVIRONMENT_HEADER_SOURCE,
  environmentHeaders
} from '../mcp-servers/mcp-environment-references'
import { listMcpServers, removeMcpServer } from '../mcp-servers/mcp-host-list'
import { addMcpServers } from '../mcp-servers/mcp-host-list-add'
import { mcpHostListFolder } from '../mcp-servers/mcp-host-list-folder'
import { mcpServersForLaunch } from '../mcp-servers/mcp-host-list-launch'
import { LazyRuntimeSkillCommands } from '../runtime/integrations/skill/lazy-runtime-skill-commands'
import { observeSkillPackage } from '../skills/package-archive/skill-package-identity'
import { installSkillFolder } from './git-source-skills'
import type * as PluginGitRepository from '../plugins/installation/plugin-git-repository'
import { startGitHttpTestServer, type GitHttpTestServer } from './git-http-test-server'
import {
  addGitSource,
  applyGitSourceItems,
  listGitSources,
  refreshGitSource,
  refreshGitWikiSkill,
  removeGitSource,
  reviewGitSourceItem
} from './git-sources-service'

/** Lowered, a download need not be of 128 MB to be too large. */
const download = vi.hoisted(() => ({ maxBytes: Infinity }))
vi.mock('../plugins/installation/plugin-git-repository', async (importActual) => {
  const actual = await importActual<typeof PluginGitRepository>()
  const readPluginGitCommit: typeof actual.readPluginGitCommit = (input, read) =>
    actual.readPluginGitCommit(
      { ...input, maxDownloadBytes: Math.min(input.maxDownloadBytes, download.maxBytes) },
      read
    )
  return { ...actual, readPluginGitCommit }
})

const base = mkdtempSync(join(tmpdir(), 'orca-git-sources-'))
const home = join(base, 'home')
const userData = join(base, 'user-data')
const work = join(base, 'work')
const bare = join(base, 'served', 'team', 'agents.git')
const shared = (name: string, file = 'SKILL.md'): string =>
  join(home, '.agents', 'skills', name, file)

const agentServers = new Set<string>()
const skillCommands = new LazyRuntimeSkillCommands({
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
const runtime = { skills: skillCommands, agentMcpServerNames: async () => agentServers }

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
  addGitSource(runtime, {
    url: `${server.url}/team/agents.git`,
    ref: '',
    parts: { skills: true, mcp: true, wiki: false }
  })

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
  setAppEnvironment({
    getPath: () => userData,
    getAppPath: () => userData,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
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
  download.maxBytes = Infinity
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
  expect(String(refused instanceof Error && refused.message)).not.toContain('wrong-pass')
  writeFileSync(join(home, '.git-credentials'), `http://robot:s3cret-pass@${host}\n`)
  const added = await add()
  expect(summary(added)).toEqual(['notes add', 'review add'])
  expect(readFileSync(join(userData, 'git-sources', 'sources.json'), 'utf8')).not.toContain(
    's3cret'
  )
})

// Windows refuses to move or delete what another program holds open, such as a scanner or an editor.
it.runIf(process.platform === 'win32')(
  'keeps the whole old skill while one of its files is locked, then updates it',
  async () => {
    const installed = await applyAll(await add())
    writeWork('skills/review/SKILL.md', skillText('review', 'two'))
    writeWork('skills/review/scripts/run.sh', '#!/bin/sh\necho two\n')
    publish()
    const refreshed = await refreshGitSource(runtime, installed.id)
    const holder = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "$f = [IO.File]::Open($env:HELD_FILE, 'Open', 'Read', 'None'); 'held'; [void][Console]::In.ReadLine(); $f.Close()"
      ],
      { env: { ...process.env, HELD_FILE: shared('review', 'scripts/run.sh') }, windowsHide: true }
    )
    try {
      await new Promise((resolve) => holder.stdout.once('data', resolve))
      expect(outcomes(await applyAll(refreshed))[0]).toMatch(/^review failed/)
      expect(readFileSync(shared('review'), 'utf8')).toContain('one')
    } finally {
      const closed = new Promise((resolve) => holder.once('close', resolve))
      holder.stdin.end('\n')
      await closed
    }
    expect(readFileSync(shared('review', 'scripts/run.sh'), 'utf8')).toContain('one')
    expect(outcomes(await applyAll(await refreshGitSource(runtime, installed.id)))).toEqual([
      'review updated'
    ])
    expect(readFileSync(shared('review', 'scripts/run.sh'), 'utf8')).toContain('two')
  },
  120_000
)

// Only on a disposable runner: Git Credential Manager keeps what this stores.
it.runIf(process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true')(
  'uses a login kept by Git Credential Manager over plain HTTP, and never opens its window',
  async () => {
    server.credential = 'robot:s3cret-pass'
    const { host } = new URL(server.url)
    writeFileSync(
      join(home, '.gitconfig'),
      '[credential]\n\thelper = manager\n\tcredentialStore = dpapi\n\tallowUnsafeRemotes = true\n'
    )
    await expect(add()).rejects.toMatchObject({ code: 'access' })
    const login = `protocol=http\nhost=${host}\nusername=robot\npassword=s3cret-pass\n\n`
    execFileSync('git', ['credential', 'approve'], { input: login })
    try {
      expect(summary(await add())).toEqual(['notes add', 'review add'])
      expect(readFileSync(join(userData, 'git-sources', 'sources.json'), 'utf8')).not.toContain(
        's3cret'
      )
    } finally {
      execFileSync('git', ['credential', 'reject'], { input: login })
    }
  },
  120_000
)

it('never follows a redirect', async () => {
  const other = await startGitHttpTestServer(join(base, 'served'))
  // Kept from a server move, say: it outranks a general setting.
  const config = `[http "${server.url}/team"]\n\tfollowRedirects = true\n`
  writeFileSync(join(home, '.gitconfig'), config)
  publishWiki({ 'Home.md': '# 홈' })
  server.redirect = other.url
  await expect(add()).rejects.toMatchObject({ code: expect.stringMatching(/access|failed/) })
  server.redirect = null
  const { id } = await addWiki()
  server.redirect = other.url
  const refreshed = await refreshGitSource(runtime, id)
  expect(refreshed.wiki).toMatchObject({ pageCount: 1, error: { code: expect.any(String) } })
  expect(other.requests).toBe(0)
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

const writeMcp = (servers: unknown): void =>
  writeWork('.mcp.json', JSON.stringify({ mcpServers: servers }))
const hostServers = async (): Promise<string[]> =>
  (await listMcpServers()).map(({ name, detail }) => `${name} ${detail}`)
const launched = async (): Promise<unknown> => (await mcpServersForLaunch('claude', 'any')).servers

it('adds, updates and removes approved MCP servers with their values read here', async () => {
  rmSync(join(work, 'skills'), { recursive: true })
  const env = { DOCS_PASSWORD: '${DOCS_PASSWORD}', LEVEL: 'one' }
  const headers = { Authorization: 'Bearer ${WEB_TOKEN}' }
  writeMcp({
    docs: { command: 'node', args: ['docs.js'], env },
    web: { url: 'http://localhost:9/mcp', headers }
  })
  publish()
  const added = await add()
  expect(added.items.map(({ name, change, missingEnv }) => [name, change, missingEnv])).toEqual([
    ['docs', 'add', ['DOCS_PASSWORD']],
    ['web', 'add', ['WEB_TOKEN']]
  ])
  expect(await hostServers()).toEqual([])

  const installed = await applyAll(added)
  expect(outcomes(installed)).toEqual(['docs added', 'web added'])
  expect(await hostServers()).toEqual(['docs node docs.js', 'web http://localhost:9/mcp'])
  expect(await launched()).toMatchObject([{ name: 'docs', env: { LEVEL: 'one' } }, { name: 'web' }])

  vi.stubEnv('DOCS_PASSWORD', 'pw-from-this-computer')
  expect(await launched()).toMatchObject([
    { env: { LEVEL: 'one', DOCS_PASSWORD: 'pw-from-this-computer' } },
    {}
  ])
  const saved: { servers: { credential?: string }[] } = JSON.parse(
    readFileSync(join(mcpHostListFolder(), '.orca', 'bot-tools.json'), 'utf8')
  )
  const credentialId = saved.servers[1]!.credential!
  const headersFor = () =>
    botToolCredentialSource({ [ENVIRONMENT_HEADER_SOURCE]: environmentHeaders })({
      host: 'local',
      folder: mcpHostListFolder(),
      credentialId,
      signal: new AbortController().signal
    })
  expect(await headersFor()).toEqual({ kind: 'unavailable' })
  vi.stubEnv('WEB_TOKEN', 'token-from-this-computer')
  expect(await headersFor()).toMatchObject({
    headers: { Authorization: 'Bearer token-from-this-computer' }
  })
  const file = readFileSync(join(mcpHostListFolder(), '.orca', 'bot-tools.json'), 'utf8')
  expect(file).not.toMatch(/from-this-computer/)

  writeMcp({ docs: { command: 'node', args: ['docs2.js'], env } })
  publish()
  const refreshed = await refreshGitSource(runtime, added.id)
  expect(summary(refreshed)).toEqual(['docs update', 'web remove'])
  expect(await hostServers()).toEqual(['docs node docs.js', 'web http://localhost:9/mcp'])
  expect(outcomes(await applyAll(refreshed))).toEqual(['docs updated', 'web removed'])
  expect(await hostServers()).toEqual(['docs node docs2.js'])
  await removeGitSource(runtime, added.id)
  expect(await hostServers()).toEqual([])
})

it("leaves the user's own and changed MCP servers alone", async () => {
  rmSync(join(work, 'skills'), { recursive: true })
  await addMcpServers([{ name: 'mine', command: 'mine', args: [] }], { nameGiven: true })
  agentServers.add('in-claude')
  writeMcp({
    mine: { command: 'other' },
    'in-claude': { command: 'other' },
    docs: { command: 'node' }
  })
  publish()
  const installed = await applyAll(await add())
  expect(summary(installed)).toEqual([
    'docs current',
    'in-claude skipped name-taken',
    'mine skipped name-taken'
  ])
  const [mine, docs] = await listMcpServers()
  expect([mine!.name, mine!.plugin, docs!.plugin?.name]).toEqual(['mine', undefined, 'team/agents'])
  await expect(removeMcpServer(docs!.id)).rejects.toMatchObject({ code: 'mcp_server_from_plugin' })

  const path = join(mcpHostListFolder(), '.orca', 'bot-tools.json')
  const file: { servers: Record<string, unknown>[] } = JSON.parse(readFileSync(path, 'utf8'))
  file.servers[1]!.args = ['changed-by-hand']
  writeFileSync(path, JSON.stringify(file))
  writeMcp({})
  publish()
  const refreshed = await refreshGitSource(runtime, installed.id)
  expect(summary(refreshed)).toEqual(['docs skipped edited-and-removed'])
  await removeGitSource(runtime, installed.id)
  expect(await hostServers()).toEqual(['mine mine', 'docs node changed-by-hand'])
  agentServers.clear()
})

it('never reads a broken .mcp.json as deleted servers', async () => {
  rmSync(join(work, 'skills'), { recursive: true })
  writeMcp({ docs: { command: 'node' } })
  publish()
  const installed = await applyAll(await add())
  writeWork('.mcp.json', '{ broken')
  publish()
  expect(summary(await refreshGitSource(runtime, installed.id))).toEqual([
    '.mcp.json invalid unreadable',
    'docs current'
  ])
})

const publishWiki = (pages: Record<string, Buffer | string>): void => {
  const wikiWork = join(base, 'wiki-work')
  const wikiBare = join(base, 'served', 'team', 'agents.wiki.git')
  rmSync(wikiWork, { recursive: true, force: true })
  mkdirSync(wikiWork)
  rmSync(wikiBare, { recursive: true, force: true })
  const inWiki = (...args: string[]) =>
    execFileSync('git', args, { cwd: wikiWork, stdio: ['ignore', 'pipe', 'pipe'] })
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=master', wikiBare])
  // As Gitea does, so a download takes only the pages Orca asks for.
  execFileSync('git', ['-C', wikiBare, 'config', 'uploadpack.allowFilter', 'true'])
  inWiki('init', '--quiet')
  for (const [name, text] of Object.entries(pages)) {
    mkdirSync(dirname(join(wikiWork, name)), { recursive: true })
    writeFileSync(join(wikiWork, name), text)
  }
  inWiki('config', 'core.compression', '0')
  inWiki('add', '-A')
  inWiki('commit', '--quiet', '-m', 'pages')
  inWiki('push', '--quiet', '--force', wikiBare, 'HEAD:master')
}

it('keeps a wiki for agents to search, also while the server is gone', async () => {
  const cp949 = Buffer.from([0xb9, 0xe8, 0xc6, 0xf7])
  publishWiki({
    'Home.md': '# 처음\r\n환영합니다\r\n',
    'Deploy-Guide.md': 'run it on Tuesday '.repeat(500),
    'Old.md': cp949,
    '_Sidebar.md': 'menu'
  })
  const source = await addGitSource(runtime, {
    url: `${server.url}/team/agents.wiki.git`,
    ref: '',
    parts: { skills: true, mcp: true, wiki: true }
  })
  expect(source).toMatchObject({
    parts: { skills: false, mcp: false, wiki: true },
    items: [],
    wiki: { pageCount: 3 }
  })
  expect(readFileSync(shared('orca-wiki'), 'utf8')).toContain('wiki search')
  expect((await readGitWikiPage('home', 0)).text).toBe('# 처음\n환영합니다\n')
  expect((await readGitWikiPage('team/agents:Old.md', 0)).text).toBe('배포')
  const first = await readGitWikiPage('Deploy Guide', 0)
  expect([first.text.length, first.nextOffset]).toEqual([6000, 6000])
  expect((await readGitWikiPage('Deploy Guide', 6000)).nextOffset).toBeUndefined()

  publishWiki({ 'Home.md': '# 처음\n바뀜\n', 'New.md': 'x', 'Deploy-Guide.md': 'short' })
  const refreshed = await refreshGitSource(runtime, source.id)
  expect(refreshed.wiki.changes).toEqual({
    added: { count: 1, names: ['New'] },
    changed: { count: 2, names: ['Deploy Guide', 'Home'] },
    removed: { count: 1, names: ['Old'] }
  })
  rmSync(join(base, 'served', 'team', 'agents.wiki.git'), { recursive: true })
  const failed = await refreshGitSource(runtime, source.id)
  expect(failed.wiki).toMatchObject({ pageCount: 3, error: { code: 'access' } })
  expect((await searchGitWikis('바뀜')).hits.map(({ ref }) => ref)).toEqual(['team/agents:Home.md'])

  await removeGitSource(runtime, source.id)
  expect(existsSync(shared('orca-wiki'))).toBe(false)
})

it('brings an installed wiki skill up to date on refresh and at start, but not one the user edited', async () => {
  publishWiki({ 'Home.md': 'x' })
  const source = await addGitSource(runtime, {
    url: `${server.url}/team/agents.wiki.git`,
    ref: '',
    parts: { skills: true, mcp: true, wiki: true }
  })
  const current = readFileSync(shared('orca-wiki'), 'utf8')
  expect(current).toContain('최대 2번 더 찾는다')

  const older = join(base, 'older', 'orca-wiki')
  mkdirSync(older, { recursive: true })
  writeFileSync(join(older, 'SKILL.md'), current.replace(/\n[^\n]*최대 2번 더 찾는다[^\n]*/, ''))
  const { observedDigest: digest } = await observeSkillPackage(older)
  for (const update of [refreshGitSource, refreshGitWikiSkill]) {
    await installSkillFolder(runtime.skills, older, { packageId: 'orca-wiki', digest })
    expect(readFileSync(shared('orca-wiki'), 'utf8')).not.toContain('최대 2번 더 찾는다')
    await update(runtime, source.id)
    expect(readFileSync(shared('orca-wiki'), 'utf8')).toBe(current)
  }
  writeFileSync(shared('orca-wiki'), `${current}내 메모\n`)
  await refreshGitSource(runtime, source.id)
  expect(readFileSync(shared('orca-wiki'), 'utf8')).toBe(`${current}내 메모\n`)
})

it('registers a repository that has no wiki, and says so', async () => {
  const source = await addGitSource(runtime, {
    url: `${server.url}/team/agents`,
    ref: '',
    parts: { skills: true, mcp: true, wiki: true }
  })
  expect(summary(source)).toEqual(['notes add', 'review add'])
  expect(source.wiki.error?.code).toBe('access')
  expect(existsSync(shared('orca-wiki'))).toBe(false)
})

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

const addDocs = (folder: string, ref = ''): Promise<GitSourceView> =>
  addGitSource(runtime, {
    url: `${server.url}/team/agents`,
    ref,
    parts: { skills: false, mcp: false, wiki: true },
    docs: { folder }
  })

it("reads a private repository's Markdown folder beside its wiki", async () => {
  publishWiki({ 'Home.md': '# 위키' })
  writeWork('docs/README.md', '# 문서\n[설치](a-b/setup.md)')
  writeWork('docs/a-b/setup.md', '# 설치 A\n![p](../../assets/p.png) ![out](../../../p.png)')
  writeWork('docs/a%20b/setup.md', '# 설치 B')
  writeWork('src/notes.md', '# 폴더 밖')
  writeWork('assets/p.png', '')
  writeFileSync(join(work, 'assets/p.png'), PNG)
  symlinkSync('../src/notes.md', join(work, 'docs/link.md'))
  publish()
  git('push', '--quiet', bare, 'HEAD:release/1.0')
  server.credential = 'robot:s3cret-pass'
  await expect(addDocs('docs')).rejects.toMatchObject({ code: 'access' })
  const { host } = new URL(server.url)
  writeFileSync(join(home, '.gitconfig'), '[credential]\n\thelper = store\n')
  writeFileSync(join(home, '.git-credentials'), `http://robot:s3cret-pass@${host}\n`)

  const docs = await addDocs('./docs/')
  expect(docs).toMatchObject({
    docs: { folder: 'docs', revision: { kind: 'branch', name: 'main' } },
    items: [],
    wiki: { pageCount: 3 }
  })
  const wiki = await addGitSource(runtime, {
    url: `${server.url}/team/agents`,
    ref: '',
    parts: { skills: false, mcp: false, wiki: true }
  })
  const listed = await listGitWikis()
  expect(listed.map(({ id, pages }) => [id, pages.map(({ title }) => title)])).toEqual([
    [docs.id, ['README', 'a%20b/setup', 'a-b/setup']],
    [wiki.id, ['Home']]
  ])
  const page = await readGitWikiPageView(docs.id, 'docs/a-b/setup.md')
  expect(page.images).toEqual([{ path: 'assets/p.png', width: 1, height: 1 }])
  expect(page.relations).toMatchObject([{ kind: 'incoming', path: 'docs/README.md' }])
  expect(await readGitWikiImage(docs.id, page.version, 'assets/p.png', 0)).toEqual({
    mime: 'image/png',
    size: PNG.length,
    data: PNG.toString('base64')
  })
  expect((await readGitWikiPageView(docs.id, 'docs/link.md')).text).toBeNull()

  await expect(addDocs('docs')).rejects.toMatchObject({ code: 'already-registered' })
  await expect(addDocs('docs', 'no-such')).rejects.toMatchObject({ code: 'ref-missing' })
  await expect(addDocs('nowhere')).rejects.toMatchObject({ code: 'docs-missing' })
  await expect(addDocs('../docs')).rejects.toMatchObject({ code: 'docs-missing' })
  expect((await addDocs('docs/a-b', 'release/1.0')).docs?.revision).toEqual({
    kind: 'branch',
    name: 'release/1.0'
  })
})

// `git add` of 2,000 new files alone takes 16 to 18 seconds on Windows CI, and longer on a slow runner.
it('keeps what fits of a large repository and names what it left out', async () => {
  for (let at = 0; at < 2001; at += 1) {
    writeWork(`docs/many/${at}.md`, String(at))
  }
  writeWork('docs/README.md', '![big](big.png) ![page](page.svg) ![long](long.png)')
  writeWork('docs/huge.md', 'x'.repeat(1024 * 1024 + 1))
  writeWork('docs/big.png', 'x'.repeat(5 * 1024 * 1024 + 1))
  writeWork('docs/page.svg', '<html></html>')
  const long = Buffer.concat([PNG, Buffer.alloc(1_000_000, 7)])
  writeFileSync(join(work, 'docs/long.png'), long)
  publish()
  const { id, wiki } = await addDocs('docs')
  expect(wiki.pageCount).toBe(2000)
  expect(wiki.leftOut).toMatchObject({ pages: 3, oversizedPages: 1, images: 2 })
  expect(wiki.leftOut?.files).toContainEqual({ path: 'docs/huge.md', reason: 'file-size' })
  expect(wiki.leftOut?.files).toContainEqual({ path: 'docs/big.png', reason: 'file-size' })
  expect(wiki.leftOut?.files).toContainEqual({ path: 'docs/page.svg', reason: 'format' })
  const [listed] = await listGitWikis()
  expect(listed).toMatchObject({ leftOutPages: 3, leftOutOversized: 1 })
  const parts: Buffer[] = []
  for (let offset = 0; offset < long.length; offset = Buffer.concat(parts).length) {
    const part = await readGitWikiImage(id, listed!.version!, 'docs/long.png', offset)
    expect(part!.data.length).toBeLessThan(590_000)
    parts.push(Buffer.from(part!.data, 'base64'))
  }
  expect(Buffer.concat(parts).equals(long)).toBe(true)
}, 120_000)

// The same with 2,500 files.
it('counts pages with the same content one by one', async () => {
  const same = 'x'.repeat(1024 * 1024 - 1)
  for (let at = 0; at < 30; at += 1) {
    writeWork(`docs/big/${at}.md`, same)
  }
  publish()
  const big = await addDocs('docs')
  expect(big.wiki).toMatchObject({ pageCount: 20, leftOut: { pages: 10 } })
  for (let at = 0; at < 2500; at += 1) {
    writeWork(`many/${at}.md`, 'same')
  }
  publish()
  const many = await addDocs('many')
  expect(many.wiki).toMatchObject({ pageCount: 2000, leftOut: { pages: 500 } })

  publishWiki(Object.fromEntries([...Array(30).keys()].map((at) => [`${at}.md`, same])))
  expect((await addWiki()).wiki).toMatchObject({ pageCount: 20, leftOut: { pages: 10 } })
}, 120_000)

const addWiki = (): Promise<GitSourceView> =>
  addGitSource(runtime, {
    url: `${server.url}/team/agents`,
    ref: '',
    parts: { skills: false, mcp: false, wiki: true }
  })

const keptTitles = async (): Promise<string[]> =>
  (await listGitWikis())[0]!.pages.map(({ title }) => title)

it('says why nothing can be searched when every page of a wiki is too large', async () => {
  publishWiki({ 'Huge.md': 'y'.repeat(1024 * 1024 + 1) })
  expect((await addWiki()).wiki).toMatchObject({ pageCount: 0, leftOut: { pages: 1 } })
  expect(await searchGitWikis('휴가')).toMatchObject({
    hits: [],
    leftOut: [{ name: 'team/agents', pages: 1, oversized: 1 }]
  })
})

// 2,000 files through a real Git server four times are slow on Windows CI.
it('keeps Home and the same pages of a wiki with too many, and says what is missing', async () => {
  const many: Record<string, string> = {}
  for (let at = 1000; at < 3100; at += 1) {
    many[`A/${at}.md`] = `쪽 ${at}`
  }
  // Home comes after 2,000 others by name and is past the size one page may have.
  const wiki = {
    ...many,
    'Home.md': `# 처음\n${'x'.repeat(1024 * 1024)}`,
    'Zebra.md': '# 얼룩말',
    'Huge.md': 'y'.repeat(1024 * 1024 + 1)
  }
  publishWiki(wiki)
  const added = await addWiki()
  expect(added.wiki).toMatchObject({
    pageCount: 2000,
    leftOut: { pages: 103, oversizedPages: 1, images: 0 }
  })
  expect(added.wiki.error).toBeUndefined()
  const kept = await keptTitles()
  expect(kept).toEqual(expect.arrayContaining(['Home', 'Zebra', 'A/1000', 'A/2997']))
  expect(kept).not.toContain('A/2998')

  const leftOut = { name: 'team/agents', pages: 103, oversized: 1 }
  expect((await searchGitWikis('얼룩말')).leftOut).toEqual([leftOut])
  expect(await readGitWikiPage('Zebra', 0)).toMatchObject({ text: '# 얼룩말', leftOut })
  await expect(readGitWikiPage('A/3099', 0)).rejects.toThrow(/103 pages were past the download/)

  // 250 new pages take the room of as many others, which are still in the wiki.
  const news = Object.fromEntries([...Array(250).keys()].map((at) => [`New${at}.md`, 'new']))
  publishWiki({ ...wiki, ...news })
  const refreshed = await refreshGitSource(runtime, added.id)
  expect(refreshed.wiki.changes).toMatchObject({
    added: { count: 250 },
    changed: { count: 0 },
    removed: { count: 0 }
  })
  const before = await keptTitles()
  expect(before).toContain('Home')
  await refreshGitSource(runtime, added.id)
  expect(await keptTitles()).toEqual(before)

  rmSync(join(base, 'served', 'team', 'agents.wiki.git'), { recursive: true })
  const failed = await refreshGitSource(runtime, added.id)
  expect(failed.wiki).toMatchObject({ pageCount: 2000, error: { code: 'access' } })
  expect(await keptTitles()).toEqual(before)
}, 120_000)

// Tens of megabytes through a real Git server are slow on Windows CI.
it('keeps what fits of a wiki whose pages together pass the size of one download', async () => {
  // Random bytes, so that neither Git nor the connection makes them any smaller.
  const small = [...Array(40).keys()].map((at) => [
    `P${10 + at}.md`,
    randomBytes(675_000).toString('base64')
  ])
  const large = [...Array(2).keys()].map((at) => [`Z${at}.md`, randomBytes(6_000_000)])
  publishWiki({ ...Object.fromEntries([...small, ...large]), 'Home.md': '# 처음' })
  download.maxBytes = 32_000_000
  const { wiki } = await addWiki()
  expect(wiki.leftOut).toMatchObject({ pages: wiki.leftOut!.files.length, oversizedPages: 0 })
  expect(wiki.pageCount + wiki.leftOut!.pages).toBe(43)
  const kept = await keptTitles()
  expect(kept[0]).toBe('Home')
  expect(kept.slice(1)).toEqual([...Array(kept.length - 1).keys()].map((at) => `P${10 + at}`))
  expect(kept).toHaveLength(24)
}, 120_000)

it('reads the page an agent names among names that differ by case', async () => {
  // Straight into the index: Mac and Windows folders can't hold both.
  for (const [path, text] of [
    ['docs/Guide.md', '# 대문자'],
    ['docs/guide.md', '# 소문자']
  ]) {
    const object = execFileSync('git', ['hash-object', '-w', '--stdin'], {
      cwd: work,
      input: text,
      encoding: 'utf8'
    }).trim()
    git('update-index', '--add', '--cacheinfo', `100644,${object},${path}`)
  }
  git('commit', '--quiet', '-m', 'case')
  git('push', '--quiet', '--force', bare, 'HEAD:main')
  await addDocs('docs')
  const text = async (name: string): Promise<string> => (await readGitWikiPage(name, 0)).text
  expect(await text('team/agents:docs/guide.md')).toBe('# 소문자')
  expect(await text('team/agents:docs/Guide.md')).toBe('# 대문자')
  expect(await text('docs/guide.md')).toBe('# 소문자')
  expect(await text('TEAM/agents:docs/GUIDE.md')).toBe('# 대문자')
})

it('hands out only the picture it saved', async () => {
  writeWork('docs/README.md', '![p](p.png)')
  writeWork('docs/p.png', '')
  writeFileSync(join(work, 'docs/p.png'), PNG)
  publish()
  const { id } = await addDocs('docs')
  const { version } = await readGitWikiPageView(id, 'docs/README.md')
  const folder = join(userData, 'git-sources', 'snapshots', version)
  const index = JSON.parse(readFileSync(join(folder, 'wiki-images.json'), 'utf8'))
  const image = index.images[0]
  const blob = join(folder, 'wiki-images', image.object)
  const read = () => readGitWikiImage(id, version, 'docs/p.png', 0)
  const changeIndex = (change: object): void =>
    writeFileSync(
      join(folder, 'wiki-images.json'),
      JSON.stringify({ ...index, images: [{ ...image, ...change }] })
    )
  expect(await read()).toMatchObject({ mime: 'image/png' })
  for (const change of [{ mime: 'text/html' }, { mime: 'image/gif' }, { size: 1 }, { size: 6e6 }]) {
    changeIndex(change)
    expect(await read()).toBeNull()
  }
  const huge = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])
  writeFileSync(blob, huge)
  changeIndex({ size: huge.length })
  expect(await read()).toBeNull()
  writeFileSync(blob, Buffer.alloc(PNG.length, '<html>'))
  changeIndex({})
  expect(await read()).toBeNull()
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
