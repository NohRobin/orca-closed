// The administrator's repositories over real Git: what a start may register, and whose choice wins.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { readGitWikiPage } from './git-wiki-reader'
import { readOrcaManagedSettings } from '../agent-launch/installation/agent-installer-settings'
import { readDefaultGitSources } from './default-git-source-entries'
import { registerDefaultGitSources, removedDefaultGitSources } from './default-git-sources'
import {
  addGitSource,
  listGitSources,
  refreshGitSource,
  removeGitSource
} from './git-sources-service'
import {
  base,
  home,
  userData,
  shared,
  runtime,
  server,
  writeWork,
  skillText,
  publish,
  add,
  summary,
  applyAll,
  publishWiki,
  setUpGitSourcesHome
} from './git-sources.test-fixture'

setUpGitSourcesHome()

const managedFile = join(base, 'managed', 'managed-settings.json')
const sourcesFile = join(userData, 'git-sources', 'sources.json')

/** Starts the app with the administrator's file as given, and waits for its downloads. */
async function start(managed: unknown, restore = false): Promise<void> {
  mkdirSync(dirname(managedFile), { recursive: true })
  const text = typeof managed === 'string' ? managed : JSON.stringify(managed)
  writeFileSync(managedFile, text)
  vi.stubEnv('ORCA_MANAGED_SETTINGS_PATH', managedFile)
  await (
    await registerDefaultGitSources(runtime, { restore })
  ).downloaded
}

const agentsDefault = (url = `${server.url}/team/agents`) => ({
  gitSources: [{ key: 'team', url, parts: ['skills', 'mcp', 'wiki'] }]
})
const otherName = (): string => `${server.url.replace('localhost', '127.0.0.1')}/team/agents`

it("registers the administrator's repository before the first sign-in and installs nothing", async () => {
  publishWiki({ 'Home.md': 'welcome' })
  server.credential = 'robot:s3cret-pass'
  // As Notepad saves it.
  const text = JSON.stringify(agentsDefault(), null, 2).replaceAll('\n', '\r\n')
  await start(`\uFEFF${text}`)
  const [waiting] = await listGitSources(runtime)
  expect(waiting).toMatchObject({
    name: 'team/agents',
    repository: { error: { code: 'access' } },
    wiki: { error: { code: 'access' } }
  })

  const { host } = new URL(server.url)
  writeFileSync(join(home, '.gitconfig'), '[credential]\n\thelper = store\n')
  writeFileSync(join(home, '.git-credentials'), `http://robot:s3cret-pass@${host}\n`)
  // A start checks nothing by itself; the user's refresh does.
  await start(agentsDefault())
  expect((await listGitSources(runtime))[0]?.repository.error?.code).toBe('access')
  const signedIn = await refreshGitSource(runtime, waiting!.id)
  expect(summary(signedIn)).toEqual(['notes add', 'review add'])
  expect((await readGitWikiPage('home', 0)).text).toBe('welcome')
  expect(existsSync(shared('review'))).toBe(false)
  expect(readFileSync(sourcesFile, 'utf8')).not.toContain('s3cret')
})

it('downloads a default once, and keeps a removed one removed until it is asked for again', async () => {
  await start(agentsDefault())
  const [first] = await listGitSources(runtime)
  await applyAll(first!)
  const { requests } = server
  await start(agentsDefault())
  expect(server.requests).toBe(requests)
  expect(await listGitSources(runtime)).toHaveLength(1)
  expect(await removedDefaultGitSources()).toEqual([])

  await removeGitSource(runtime, first!.id)
  await start(agentsDefault())
  await start(agentsDefault(otherName()))
  expect(await listGitSources(runtime)).toEqual([])
  expect(await removedDefaultGitSources()).toEqual(['team/agents'])
  await start(agentsDefault(), true)
  expect(summary((await listGitSources(runtime))[0]!)).toEqual(['notes add', 'review add'])
  expect(await removedDefaultGitSources()).toEqual([])
})

it("follows the administrator's new address without losing what is installed", async () => {
  await start(agentsDefault())
  const [before] = await listGitSources(runtime)
  await applyAll(before!)
  writeFileSync(shared('notes'), skillText('notes', 'my edit'))
  writeWork('skills/review/SKILL.md', skillText('review', 'two'))
  writeWork('skills/notes/SKILL.md', skillText('notes', 'two'))
  publish()
  await start(agentsDefault(otherName()))
  const [after, ...rest] = await listGitSources(runtime)
  expect(rest).toEqual([])
  expect(after).toMatchObject({ id: before!.id, url: otherName() })
  expect(summary(after!)).toEqual(['notes skipped edited', 'review update'])
  expect(readFileSync(shared('review'), 'utf8')).toContain('one')
  await expect(
    addGitSource(runtime, { url: otherName(), ref: '', parts: after!.parts })
  ).rejects.toMatchObject({ code: 'already-registered' })
})

it('never changes a repository the user added, before or after the default', async () => {
  const own = await add()
  await start(agentsDefault())
  await start(agentsDefault(otherName()))
  const unchanged = { id: own.id, url: own.url, parts: own.parts }
  expect(await listGitSources(runtime)).toMatchObject([unchanged])

  await removeGitSource(runtime, own.id)
  await start(agentsDefault(`${server.url}/team/agents.git`), true)
  await removeGitSource(runtime, own.id)
  await add()
  await start(agentsDefault(otherName()))
  expect(await listGitSources(runtime)).toMatchObject([unchanged])
})

it('changes nothing when the file is broken, gone or no longer names the repository', async () => {
  await start(agentsDefault())
  await applyAll((await listGitSources(runtime))[0]!)
  const before = readFileSync(sourcesFile, 'utf8')
  for (const managed of ['{"gitSources": [', '[]', { gitSources: 'x' }, { gitSources: [] }, {}]) {
    await start(managed)
    expect(readFileSync(sourcesFile, 'utf8')).toBe(before)
  }
  rmSync(managedFile)
  await registerDefaultGitSources(runtime)
  expect(readFileSync(sourcesFile, 'utf8')).toBe(before)
  expect(existsSync(shared('review'))).toBe(true)
})

it('refuses bad entries without repeating them, and never contacts an outside address', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const url = `${server.url}/team/agents`
  await start({
    gitSources: [
      { key: 'password', url: 'http://robot:s3cret-pass@git.example.internal/team/a' },
      { key: 'token', url: 'http://s3cret-token@git.example.internal/team/a' },
      { key: 'part', url, parts: ['s3cret-part'] },
      { url },
      { key: 'outside', url: 'http://8.8.8.8/team/outside' },
      { key: 'skills', url, parts: ['skills'] },
      { key: 'wiki', url, parts: ['wiki'] }
    ]
  })
  const logged = warn.mock.calls.flat().join('\n')
  warn.mockRestore()
  expect(logged).toContain('url-credentials')
  expect(logged + readFileSync(sourcesFile, 'utf8')).not.toContain('s3cret')
  const sources = await listGitSources(runtime)
  expect(summary(sources[1]!)).toEqual(['notes add', 'review add'])
  expect(sources).toMatchObject([
    { name: 'team/outside', repository: { error: { code: 'external-address' } } },
    { name: 'team/agents', parts: { skills: true, mcp: false, wiki: true } }
  ])
})

it('reads the file where Windows keeps it, and from no share outside the company', async () => {
  const programData = join(base, 'ProgramData')
  mkdirSync(join(programData, 'Orca'), { recursive: true })
  const text = JSON.stringify(agentsDefault('http://git.example.internal:3000/team/agents'))
  writeFileSync(join(programData, 'Orca', 'managed-settings.json'), text)
  const read = (env: NodeJS.ProcessEnv) =>
    readDefaultGitSources(() => readOrcaManagedSettings({ env, platform: 'win32' }))
  expect(await read({ ProgramData: programData })).toMatchObject([
    { key: 'team', url: 'http://git.example.internal:3000/team/agents', ref: '' }
  ])
  await expect(
    read({ ORCA_MANAGED_SETTINGS_PATH: '\\\\8.8.8.8\\orca\\managed-settings.json' })
  ).rejects.toMatchObject({ reason: 'external-address' })
})

it('registers the repositories of the example file', async () => {
  const example = readFileSync('docs/closed-network-examples/orca-managed-settings.example.json')
  const entries = await readDefaultGitSources(async () => JSON.parse(example.toString('utf8')))
  expect(entries.map(({ key, parts }) => [key, parts])).toEqual([
    ['team-agents', { skills: true, mcp: true, wiki: false }],
    ['team-wiki', { skills: false, mcp: false, wiki: true }]
  ])
})

it('leaves removed defaults removed when its record of them is unreadable', async () => {
  await start(agentsDefault())
  await removeGitSource(runtime, (await listGitSources(runtime))[0]!.id)
  writeFileSync(join(userData, 'git-sources', 'defaults.json'), '{')
  await expect(start(agentsDefault())).rejects.toMatchObject({ code: 'state-unreadable' })
  expect(await listGitSources(runtime)).toEqual([])
  expect(await removedDefaultGitSources()).toEqual(['team/agents'])
  await start(agentsDefault(), true)
  expect(await listGitSources(runtime)).toHaveLength(1)
})
