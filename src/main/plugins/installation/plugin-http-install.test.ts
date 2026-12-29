// Real Git over plain HTTP, the only scheme many company Gitea servers offer: install, catalog,
// update, sign-in and removal, and the refusal of a server outside the company network.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import {
  startGitHttpTestServer,
  type GitHttpTestServer
} from '../../git-sources/git-http-test-server'
import { PluginMarketplaceInstaller } from '../catalog/plugin-marketplace-installer'
import { PluginMarketplaceService } from '../catalog/plugin-marketplace-service'
import { gitInstallCandidate } from '../cli/plugin-cli-install-candidates'
import { discoverPlugins, getUserPluginsDir } from '../discovery/plugin-discovery'
import { installPluginFromGit, readPluginLockfile, removeInstalledPlugin } from './plugin-install'
import { readPluginGitCommit } from './plugin-git-repository'
import { resolvePluginGitSource } from './plugin-git-ref-resolution'

const base = realpathSync(mkdtempSync(join(tmpdir(), 'orca-plugin-http-')))
const home = join(base, 'home')
const served = join(base, 'served')
const userDataPath = join(base, 'user-data')
const pluginsDir = getUserPluginsDir(userDataPath)
const hostVersion = '1.4.214'
let server: GitHttpTestServer

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

/** Commits `files` to `<served>/<path>.git` and returns the commit. */
function publish(path: string, files: Record<string, unknown>, tag?: string): string {
  const work = join(base, 'work', path)
  const bare = join(served, `${path}.git`)
  mkdirSync(work, { recursive: true })
  mkdirSync(bare, { recursive: true })
  git(bare, 'init', '--quiet', '--bare', '--initial-branch=main')
  git(bare, 'config', 'uploadpack.allowFilter', 'true')
  git(bare, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  git(work, 'init', '--quiet', '--initial-branch=main')
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(work, name)), { recursive: true })
    writeFileSync(join(work, name), JSON.stringify(content))
  }
  git(work, 'add', '-A')
  git(work, 'commit', '--quiet', '-m', 'change')
  if (tag) {
    git(work, 'tag', tag)
  }
  git(work, 'push', '--quiet', '--tags', bare, 'HEAD:main')
  return git(work, 'rev-parse', 'HEAD')
}

const manifest = (version: string): unknown => ({
  manifestVersion: 1,
  id: 'notes',
  publisher: 'ignored',
  name: 'Notes',
  version,
  engines: { orca: '>=1.0.0' },
  pluginApi: 1,
  contributes: { commands: [], events: [] },
  capabilities: []
})

const catalogs = (): {
  marketplace: PluginMarketplaceService
  installer: PluginMarketplaceInstaller
} => {
  const marketplace = new PluginMarketplaceService({
    pluginsDataDir: join(userDataPath, 'catalogs'),
    hostVersion
  })
  const installer = new PluginMarketplaceInstaller({
    marketplace,
    userDataPath,
    hostVersion,
    revokeConsent: () => async () => {}
  })
  return { marketplace, installer }
}

beforeAll(async () => {
  for (const [name, value] of Object.entries({
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid'
  })) {
    vi.stubEnv(name, value)
  }
  server = await startGitHttpTestServer(served)
})

afterAll(async () => {
  await server.close()
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

beforeEach(() => {
  server.credential = null
  server.redirect = null
  for (const folder of [home, served, userDataPath, join(base, 'work')]) {
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
  }
})

it('installs, updates and removes a plugin from a plain HTTP server', async () => {
  const first = publish('gitea/team/notes', { 'orca-plugin.json': manifest('1.0.0') }, 'v1.0.0')
  const url = `${server.url}/gitea/team/notes.git`
  const resolved = await resolvePluginGitSource({ url, ref: '' })
  expect(resolved).toMatchObject({ ok: true, ref: 'v1.0.0', commit: first })
  expect(await installPluginFromGit({ pluginsDir, url, ref: 'v1.0.0', hostVersion })).toMatchObject(
    { ok: true, pluginKey: 'team.notes', version: '1.0.0', resolvedCommit: first }
  )

  publish('gitea/team/notes', { 'orca-plugin.json': manifest('1.1.0') }, 'v1.1.0')
  const candidate = await gitInstallCandidate(
    { userDataPath, hostVersion, executionHost: 'test', blockedPluginReason: () => null },
    { url, ref: '' }
  )
  expect(await candidate!.install()).toMatchObject({ ok: true, version: '1.1.0' })
  await candidate!.dispose()
  expect((await readPluginLockfile(pluginsDir)).plugins['team.notes']).toMatchObject({
    version: '1.1.0',
    source: { kind: 'git', url }
  })

  await removeInstalledPlugin({
    pluginsDir,
    pluginsDataDir: join(userDataPath, 'plugins-data'),
    pluginKey: 'team.notes'
  })
  expect((await readPluginLockfile(pluginsDir)).plugins).toEqual({})
})

it('registers a catalog over HTTP and installs what it lists over HTTP, also after a restart', async () => {
  const commit = publish('team/notes', { 'orca-plugin.json': manifest('1.0.0') })
  const url = `${server.url}/team/notes.git`
  publish('team/catalog', {
    'orca-marketplace.json': {
      name: 'Team',
      owner: 'team',
      plugins: [
        {
          id: 'team.notes',
          description: 'Notes',
          source: { kind: 'git', url, ref: 'main' }
        }
      ]
    }
  })
  const source = { kind: 'git' as const, url: `${server.url}/team/catalog`, ref: 'main' }
  await catalogs().marketplace.addSource(source)

  const { marketplace, installer } = catalogs()
  const state = (await marketplace.listSources()).find(({ source: { url } }) => url === source.url)!
  expect(state.marketplace?.name).toBe('Team')
  const preview = await installer.preview(state.id, 'team.notes')
  expect(preview.resolvedCommit).toBe(commit)
  expect(await installer.install(preview)).toMatchObject({ ok: true, pluginKey: 'team.notes' })
})

it('says where to sign in when an HTTP server asks for a login, and uses a stored one', async () => {
  publish('team/notes', { 'orca-plugin.json': manifest('1.0.0') }, 'v1.0.0')
  const url = `${server.url}/team/notes`
  const host = {
    userDataPath,
    hostVersion,
    executionHost: 'test',
    blockedPluginReason: (): null => null
  }
  server.credential = 'robot:s3cret-pass'
  await expect(gitInstallCandidate(host, { url, ref: '' })).rejects.toMatchObject({
    code: 'git_auth_failed',
    data: {
      transport: 'http',
      nextSteps: expect.arrayContaining([expect.stringContaining('allowUnsafeRemotes')])
    }
  })
  writeFileSync(join(home, '.gitconfig'), '[credential]\n\thelper = store\n')
  writeFileSync(join(home, '.git-credentials'), `http://robot:s3cret-pass@${new URL(url).host}\n`)
  const candidate = await gitInstallCandidate(host, { url, ref: '' })
  expect(await candidate!.install()).toMatchObject({ ok: true })
  await candidate!.dispose()
  expect(readFileSync(join(pluginsDir, 'plugins.lock.json'), 'utf8')).not.toContain('s3cret')
})

it('never sends plain HTTP outside the company network, also through a Git setting or redirect', async () => {
  const outside = 'http://203.0.113.7/team/notes'
  expect(await resolvePluginGitSource({ url: outside, ref: '' })).toMatchObject({
    ok: false,
    reason: 'external-address',
    host: '203.0.113.7'
  })
  expect(await installPluginFromGit({ pluginsDir, url: outside, ref: '', hostVersion })).toEqual({
    ok: false,
    error: expect.stringContaining('ORCA_INTERNAL_MODEL_HOSTS')
  })
  await expect(
    catalogs().marketplace.addSource({ kind: 'git', url: outside, ref: 'main' })
  ).rejects.toThrow('ORCA_INTERNAL_MODEL_HOSTS')

  publish('team/notes', { 'orca-plugin.json': manifest('1.0.0') }, 'v1.0.0')
  const url = `${server.url}/team/notes`
  const other = await startGitHttpTestServer(served)
  server.redirect = other.url
  expect(await installPluginFromGit({ pluginsDir, url, ref: '', hostVersion })).toMatchObject({
    ok: false
  })
  server.redirect = null
  await other.close()
  writeFileSync(
    join(home, '.gitconfig'),
    `[url "http://203.0.113.7/"]\n\tinsteadOf = ${server.url}/\n`
  )
  expect(await resolvePluginGitSource({ url, ref: '' })).toMatchObject({
    ok: false,
    reason: 'external-address'
  })
})

it.each([
  ['the server', (url: string) => `[http "${new URL(url).origin}"]\n\tfollowRedirects = true\n`],
  ['the repository', (url: string) => `[http "${url}"]\n\tfollowRedirects = true\n`],
  [
    'the server, only inside the download folder',
    (url: string) => {
      writeFileSync(
        join(home, 'more.gitconfig'),
        `[http "${new URL(url).origin}/team"]\n\tfollowRedirects = true\n`
      )
      return '[includeIf "gitdir:**/orca-plugin-*/**"]\n\tpath = ~/more.gitconfig\n'
    }
  ]
])(
  'contacts no other address when Git is set to follow redirects from %s',
  async (_name, config) => {
    const commit = publish('team/notes', { 'orca-plugin.json': manifest('1.0.0') }, 'v1.0.0')
    const url = `${server.url}/team/notes`
    const other = await startGitHttpTestServer(served)
    try {
      writeFileSync(join(home, '.gitconfig'), config(url))
      server.redirect = other.url
      expect(await resolvePluginGitSource({ url, ref: '' })).toMatchObject({ ok: false })
      for (const ref of ['', 'v1.0.0', commit]) {
        expect(await installPluginFromGit({ pluginsDir, url, ref, hostVersion })).toMatchObject({
          ok: false
        })
      }
      // The server starts redirecting only once files are asked for one by one.
      server.redirect = null
      await expect(
        readPluginGitCommit(
          { url, ref: 'main', workingDirectory: base, maxDownloadBytes: 1e6, blobless: true },
          async (repository, _commit, blobFetcher) => {
            server.redirect = other.url
            await blobFetcher!.fetchObjects([git(repository, 'rev-parse', 'HEAD:orca-plugin.json')])
          }
        )
      ).rejects.toThrow()
      expect(other.requests).toBe(0)

      server.redirect = null
      expect(await installPluginFromGit({ pluginsDir, url, ref: '', hostVersion })).toMatchObject({
        ok: true
      })
    } finally {
      await other.close()
    }
  }
)

it('does not download when the download folder gets another address', async () => {
  publish('team/notes', { 'orca-plugin.json': manifest('1.0.0') }, 'v1.0.0')
  const url = `${server.url}/team/notes`
  const other = await startGitHttpTestServer(served)
  try {
    writeFileSync(
      join(home, 'more.gitconfig'),
      `[url "${other.url}/"]\n\tinsteadOf = ${server.url}/\n`
    )
    writeFileSync(
      join(home, '.gitconfig'),
      '[includeIf "gitdir:**/orca-plugin-*/**"]\n\tpath = ~/more.gitconfig\n'
    )
    expect(await installPluginFromGit({ pluginsDir, url, ref: '', hostVersion })).toMatchObject({
      ok: false
    })
    expect(other.requests).toBe(0)
  } finally {
    await other.close()
  }
})

it.each([
  ['https://203.0.113.7/team/notes.git', '203.0.113.7'],
  ['ssh://git@203.0.113.7:2222/team/notes.git', '203.0.113.7:2222'],
  ['git@203.0.113.7:team/notes.git', '203.0.113.7']
])(
  'refuses %s before Git connects, for a new install, an update and a catalog',
  async (url, host) => {
    const connected = join(base, 'connected')
    vi.stubEnv('GIT_SSH_COMMAND', `touch "${connected}" #`)
    const commit = 'a'.repeat(40)
    expect(await resolvePluginGitSource({ url, ref: '' })).toMatchObject({
      ok: false,
      reason: 'external-address',
      host
    })
    // An exact commit resolves without the network, so the download has to check too.
    for (const ref of ['', commit]) {
      expect(await installPluginFromGit({ pluginsDir, url, ref, hostVersion })).toEqual({
        ok: false,
        error: expect.stringContaining('ORCA_INTERNAL_MODEL_HOSTS')
      })
    }
    await expect(
      catalogs().marketplace.addSource({ kind: 'git', url, ref: 'main' })
    ).rejects.toThrow('ORCA_INTERNAL_MODEL_HOSTS')
    expect(existsSync(connected)).toBe(false)
  }
)

it('follows insteadOf before judging an address, and takes a host the company vouches for', async () => {
  writeFileSync(
    join(home, '.gitconfig'),
    '[url "https://203.0.113.7/"]\n\tinsteadOf = https://git.example.internal/\n'
  )
  expect(
    await resolvePluginGitSource({ url: 'https://git.example.internal/team/notes', ref: '' })
  ).toMatchObject({ ok: false, reason: 'external-address', host: '203.0.113.7' })

  const commit = publish('team/notes', { 'orca-plugin.json': manifest('1.0.0') }, 'v1.0.0')
  const shim = join(__dirname, '../catalog/plugin-private-marketplace-ssh-shim.cjs')
  vi.stubEnv('GIT_SSH_COMMAND', `"${process.execPath}" "${shim}"`.replaceAll('\\', '/'))
  vi.stubEnv('GIT_SSH_VARIANT', 'ssh')
  vi.stubEnv(
    'ORCA_TEST_SSH_REPOSITORIES',
    JSON.stringify({ '/team/notes.git': join(served, 'team/notes.git') })
  )
  const url = 'ssh://git@203.0.113.7/team/notes.git'
  vi.stubEnv('ORCA_INTERNAL_MODEL_HOSTS', 'other.example.com, 203.0.113.7')
  expect(await installPluginFromGit({ pluginsDir, url, ref: 'v1.0.0', hostVersion })).toMatchObject(
    { ok: true, resolvedCommit: commit }
  )

  // Losing the approval stops updates, not the plugin already here.
  vi.stubEnv('ORCA_INTERNAL_MODEL_HOSTS', '')
  expect(await installPluginFromGit({ pluginsDir, url, ref: '', hostVersion })).toMatchObject({
    ok: false
  })
  expect((await readPluginLockfile(pluginsDir)).plugins['team.notes']).toMatchObject({
    version: '1.0.0'
  })
  expect(await discoverPlugins({ pluginsDir, hostVersion, devPluginPaths: [] })).toMatchObject([
    { pluginKey: 'team.notes', manifest: { version: '1.0.0' } }
  ])
})
