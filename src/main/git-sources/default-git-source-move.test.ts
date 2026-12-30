// The administrator moves a repository: nothing its old address gave may pass for the new one's.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import type { GitSourceView } from '../../shared/git-sources/git-sources'
import { registerDefaultGitSources } from './default-git-sources'
import { listGitSources, refreshGitSource } from './git-sources-service'
import { listGitWikis, readGitWikiPage } from './git-wiki-reader'
import {
  applyAll,
  bare,
  base,
  outcomes,
  publish,
  publishWiki,
  runtime,
  server,
  setUpGitSourcesHome,
  shared,
  skillText,
  summary,
  userData,
  writeWork
} from './git-sources.test-fixture'

setUpGitSourcesHome()

const stateFile = (name: string): string => join(userData, 'git-sources', name)
const oldWiki = bare.replace(/\.git$/, '.wiki.git')
const moved = join(base, 'served', 'team', 'moved.git')
const movedWiki = join(base, 'served', 'team', 'moved.wiki.git')

async function register(name: string): Promise<{ downloaded: Promise<void> }> {
  const file = join(base, 'managed', 'managed-settings.json')
  mkdirSync(join(base, 'managed'), { recursive: true })
  const url = `${server.url}/team/${name}`
  writeFileSync(file, JSON.stringify({ gitSources: [{ key: 'team', url }] }))
  vi.stubEnv('ORCA_MANAGED_SETTINGS_PATH', file)
  return registerDefaultGitSources(runtime)
}
const start = async (name: string): Promise<void> => (await register(name)).downloaded
const theOnly = async (): Promise<GitSourceView> => {
  const [source, ...rest] = await listGitSources(runtime)
  expect(rest).toEqual([])
  return source!
}

/** The old address: `review` installed from it, a newer one offered, and a wiki. */
let offered: GitSourceView
beforeEach(async () => {
  publishWiki({ 'Home.md': 'old wiki' })
  await start('agents')
  const first = await theOnly()
  await applyAll(
    first,
    first.items.filter(({ name }) => name === 'review')
  )
  writeWork('skills/review/SKILL.md', skillText('review', 'old address, unapproved'))
  publish()
  offered = await refreshGitSource(runtime, first.id)
  expect(summary(offered)).toEqual(['notes add', 'review update'])
})

function publishMoved({ repository = true, wiki = true } = {}): void {
  writeWork('skills/review/SKILL.md', skillText('review', 'new address'))
  publish()
  publishWiki({ 'Home.md': 'new wiki' })
  if (repository) {
    cpSync(bare, moved, { recursive: true })
  }
  if (wiki) {
    cpSync(oldWiki, movedWiki, { recursive: true })
  }
}

async function expectOldInstallOnly(): Promise<void> {
  expect(readFileSync(shared('review'), 'utf8')).toContain('one')
  expect(existsSync(shared('notes'))).toBe(false)
}

it('offers and shows nothing of the old address when the new one gives nothing', async () => {
  await start('moved')
  const source = await theOnly()
  expect(source).toMatchObject({ id: offered.id, name: 'team/moved', items: [] })
  expect(source.repository).toEqual({ error: expect.objectContaining({ code: 'access' }) })
  expect(source.wiki.pageCount).toBe(0)
  expect((await listGitWikis())[0]?.pages).toEqual([])
  await expect(readGitWikiPage('home', 0)).rejects.toThrow()
  // The approval was read from the old address, before it moved.
  expect(outcomes(await applyAll(offered))).toEqual(['notes skipped stale', 'review skipped stale'])
  await expectOldInstallOnly()
})

it('shows the half that arrived and nothing old for the half that did not', async () => {
  publishMoved({ repository: false })
  await start('moved')
  expect(await theOnly()).toMatchObject({
    items: [],
    repository: { error: { code: 'access' } },
    wiki: { pageCount: 1 }
  })
  expect((await readGitWikiPage('home', 0)).text).toBe('new wiki')

  await start('agents')
  rmSync(movedWiki, { recursive: true })
  publishMoved({ wiki: false })
  await start('moved')
  const source = await theOnly()
  expect(summary(source)).toEqual(['notes add', 'review update'])
  expect(source.wiki).toMatchObject({ error: { code: 'access' }, pageCount: 0 })
  await expect(readGitWikiPage('home', 0)).rejects.toThrow()
  await expectOldInstallOnly()
})

it('downloads the new address at the next start when the app was closed before it arrived', async () => {
  publishMoved()
  const oldRecords = readFileSync(stateFile('defaults.json'), 'utf8')
  let release = (): void => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  server.hold = () => held
  const { downloaded } = await register('moved')
  expect(await theOnly()).toMatchObject({ name: 'team/moved', items: [] })
  const closedAt = readFileSync(stateFile('sources.json'), 'utf8')
  release()
  await downloaded

  // Closed during the download, then between the two files that record the move.
  for (const records of [readFileSync(stateFile('defaults.json'), 'utf8'), oldRecords]) {
    writeFileSync(stateFile('sources.json'), closedAt)
    writeFileSync(stateFile('defaults.json'), records)
    await start('moved')
    const source = await theOnly()
    expect(summary(source)).toEqual(['notes add', 'review update'])
    expect((await readGitWikiPage('home', 0)).text).toBe('new wiki')
    expect(readFileSync(stateFile('defaults.json'), 'utf8')).toContain('/team/moved')
  }
  await expectOldInstallOnly()
})

it('drops what the old address answers after the new one', async () => {
  let release = (): void => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  server.hold = (path) => (path.startsWith('/team/agents') ? held : undefined)
  const late = refreshGitSource(runtime, offered.id)
  publishMoved()
  // What the late answer brings, unlike the new address.
  writeWork('skills/late/SKILL.md', skillText('late', 'late'))
  publish()
  await start('moved')
  const arrived = await theOnly()
  expect(summary(arrived)).toEqual(['notes add', 'review update'])
  release()
  expect((await late).name).toBe('team/moved')
  expect(await theOnly()).toEqual(arrived)
  expect((await readGitWikiPage('home', 0)).text).toBe('new wiki')
})

it('keeps downloads an older Orca wrote back without their address', async () => {
  const text = readFileSync(stateFile('sources.json'), 'utf8')
  const older = JSON.stringify(JSON.parse(text), (key, value) =>
    key === 'from' ? undefined : value
  )
  expect(older).not.toBe(JSON.stringify(JSON.parse(text)))
  writeFileSync(stateFile('sources.json'), older)
  const { requests } = server
  await start('agents')
  expect(server.requests).toBe(requests)
  expect(await theOnly()).toEqual(offered)
})
