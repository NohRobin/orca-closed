import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  expect,
  installedOrca,
  openWindow,
  pass,
  run,
  runPhase
} from './installed-orca-session.mjs'

const [phase, ...where] = process.argv.slice(2)
const orca = installedOrca(where)
const localKey = 'local.release-notes'
const httpKey = 'team.release-notes'
const project = join(orca.folder, 'sample-project')
const plugin = join(orca.folder, 'release-notes')
const keybindings = join(homedir(), '.orca', 'keybindings.json')
/** What the phone and emulator features removed after closed.9 kept in a profile. */
const PHONE_SETTINGS = {
  experimentalMobile: true,
  mobileEmulatorEnabled: true,
  androidSdkPath: 'C:\\Android',
  mobilePairingConnectionMode: 'local-only',
  mobilePairingCustomAddresses: ['100.64.0.1']
}
const SHORTCUTS = { 'tab.newSimulator': ['Mod+Alt+9'], 'tab.newBrowser': ['Mod+Alt+8'] }
const PHONE_WORDS = /mobile|phone|emulator|simulator|\bQR\b/i
let browser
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
/** Git names a repository's folder with `/`, on Windows too. */
const isProject = ({ path }) => resolve(path) === project
const phoneRows = () =>
  JSON.parse(readFileSync(join(orca.userData, 'orca-devices.json'), 'utf8')).filter(
    ({ scope }) => scope === 'mobile'
  )
const listPlugins = () => orca.rpc('plugins.list', null)

async function verifySavedHistory() {
  const { repos } = await orca.rpc('repo.list', {})
  expect(
    'Repository added before the upgrade',
    repos.some((repo) => repo.id === orca.state().repoId && isProject(repo)),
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
  const repo = repos.find(isProject)
  expect('Added the synthetic project', repo?.id, repos)
  orca.keep({ repoId: repo.id })
  await verifySavedHistory()
  pass('the previous release saved the project and local plugin')
  await seedPhone()
}

/** Skipped once the release before is one without the phone features. */
async function seedPhone() {
  if (!/--mobile/.test(await cli('pair', '--help'))) {
    console.log(
      'NOTE the release before has no phone features; an old phone profile was not checked'
    )
    return
  }
  mkdirSync(join(homedir(), '.orca'), { recursive: true })
  writeFileSync(keybindings, JSON.stringify({ version: 1, keybindings: SHORTCUTS }))
  await cli('pair', '--mobile', '--address', '127.0.0.1', '--json')
  expect('A phone in the previous release', phoneRows().length === 1, phoneRows().length)
  await orca.stop()
  const window = await openWindow(orca)
  browser = window.browser
  const saved = await window.page.evaluate(async (settings) => {
    await globalThis.api.settings.set(settings)
    return globalThis.api.settings.get()
  }, PHONE_SETTINGS)
  expect('The phone settings', saved.mobileEmulatorEnabled && saved.experimentalMobile, saved)
  orca.keep({ phone: true })
  pass('the previous release saved a phone, phone settings and an emulator shortcut')
}

async function verifyPhoneGone(page) {
  for (const args of [['--help'], ['pair', '--help'], ['serve', '--help']]) {
    // The browser's own screen sizes keep their name.
    const found = (await cli(...args))
      .split('\n')
      .filter((line) => PHONE_WORDS.test(line) && !/set device/.test(line))
    expect(`orca ${args.join(' ')} names a phone feature`, found.length === 0, found)
  }
  pass('the command line help names no phone feature')
  if (!orca.state().phone) {
    return
  }
  const { settings, keys } = await page.evaluate(async () => ({
    settings: await globalThis.api.settings.get(),
    keys: await globalThis.api.keybindings.get()
  }))
  const kept = Object.keys(PHONE_SETTINGS).filter((key) => key in settings)
  expect('Phone settings that stayed', kept.length === 0, kept)
  if (keys.path === keybindings) {
    const shortcuts = { 'tab.newBrowser': SHORTCUTS['tab.newBrowser'] }
    expect(
      'The shortcuts',
      keys.diagnostics.length === 0 && JSON.stringify(keys.overrides) === JSON.stringify(shortcuts),
      keys
    )
  } else {
    // Electron on a Mac asks the system for the home folder, not HOME.
    console.log('NOTE the shortcuts are read elsewhere here, so they were not checked')
  }
  expect('A phone that stayed', phoneRows().length === 0, phoneRows().length)
  pass('a profile with a phone opens without it, and keeps the other shortcuts')
}

async function verifyExternalPluginsRefused() {
  for (const url of [
    'https://github.com/example/orca-plugin.git',
    'ssh://git@github.com/example/orca-plugin.git',
    'git@github.com:example/orca-plugin.git'
  ]) {
    const refusal = await cli('plugin', 'install', url, '--ref', 'main', '--json').then(
      () => 'installed',
      (error) => error.message
    )
    expect(
      `The outside address ${url}`,
      /github\.com isn't recognized as a company network address, so Orca didn't connect/.test(
        refusal
      ),
      refusal
    )
  }
  pass('plugins from outside addresses are refused before Orca connects, over HTTPS and SSH')
}

async function upgrade(server) {
  const window = await openWindow(orca)
  browser = window.browser
  const errors = []
  window.page.on('pageerror', (error) => errors.push(error.message))
  await verifySavedHistory()
  await verifyPhoneGone(window.page)
  await verifyExternalPluginsRefused()
  await orca.publish('release-notes', { 'orca-plugin.json': manifest })
  const url = `${server.url}/team/release-notes.git`
  await cli('plugin', 'install', url, '--ref', 'main', '--json')
  orca.keep({ pluginUrl: url })
  expect('Errors in the window', errors.length === 0, errors)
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

await runPhase(orca, { seed, upgrade, 'prepare-rollback': prepareRollback, rollback }, phase, () =>
  browser?.close().catch(() => undefined)
)
