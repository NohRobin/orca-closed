import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, installedOrca, pass, run, runPhase } from './installed-orca-session.mjs'

const [phase, ...where] = process.argv.slice(2)
const orca = installedOrca(where)
const localKey = 'local.release-notes'
const httpKey = 'team.release-notes'
const project = join(orca.folder, 'sample-project')
const plugin = join(orca.folder, 'release-notes')
const cli = (...args) => run(orca.cli, args, { env: orca.env })
const manifest = JSON.stringify({
  manifestVersion: 1,
  id: 'release-notes',
  publisher: 'local',
  name: 'Release Notes Fixture',
  version: '1.0.0',
  engines: { orca: '>=1.0.0' },
  pluginApi: 1,
  contributes: { commands: [], events: [] },
  capabilities: []
})
const listPlugins = () => orca.rpc('plugins.list', null)

async function verifySavedHistory() {
  const { repos } = await orca.rpc('repo.list', {})
  expect(
    'Repository added before the upgrade',
    repos.some((repo) => repo.id === orca.state().repoId && repo.path === project),
    repos
  )
  const plugins = await listPlugins()
  expect(
    'Local plugin installed before the upgrade',
    plugins.some(({ pluginKey, version }) => pluginKey === localKey && version === '1.0.0'),
    plugins
  )
}

async function seed() {
  await orca.start()
  mkdirSync(project, { recursive: true })
  mkdirSync(plugin, { recursive: true })
  writeFileSync(join(plugin, 'orca-plugin.json'), manifest)
  await run('git', ['init', '--quiet', '-b', 'main'], { cwd: project })
  writeFileSync(join(project, 'README.md'), '# Release history fixture\n')
  await run('git', ['add', 'README.md'], { cwd: project })
  await run(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '--quiet',
      '-m',
      'fixture'
    ],
    { cwd: project }
  )
  await cli('repo', 'add', '--path', project, '--kind', 'git', '--json')
  await cli('plugin', 'install', plugin, '--json')
  const { repos } = await orca.rpc('repo.list', {})
  const repo = repos.find((entry) => entry.path === project)
  expect('Added the synthetic project', repo?.id, repos)
  orca.keep({ repoId: repo.id })
  await verifySavedHistory()
  pass('the previous release saved the project and local plugin')
}

async function upgrade(server) {
  await orca.start()
  await verifySavedHistory()
  await orca.publish('release-notes', { 'orca-plugin.json': manifest })
  const url = `${server.url}/team/release-notes.git`
  await cli('plugin', 'install', url, '--ref', 'main', '--json')
  orca.keep({ pluginUrl: url })
  pass('the upgrade kept the project and local plugin and installed a plugin over HTTP')
}

async function prepareRollback() {
  await orca.start()
  await verifySavedHistory()
  const lockPath = join(orca.userData, 'plugins', 'plugins.lock.json')
  const lock = () => JSON.parse(readFileSync(lockPath, 'utf8')).plugins
  expect(
    'HTTP plugin provenance survived a restart',
    lock()[httpKey]?.source.url === orca.state().pluginUrl
  )
  await cli('plugin', 'uninstall', httpKey, '--json')
  expect('Removed the HTTP plugin before rollback', !lock()[httpKey] && !!lock()[localKey])
  pass('removing the HTTP plugin kept the compatible plugin record')
}

async function rollback() {
  await orca.start()
  await verifySavedHistory()
  const plugins = await listPlugins()
  expect(
    'HTTP plugin stays removed',
    !plugins.some(({ pluginKey }) => pluginKey === httpKey),
    plugins
  )
  pass('after rollback the previous release can read the project and compatible plugin')
}

await runPhase(orca, { seed, upgrade, 'prepare-rollback': prepareRollback, rollback }, phase)
