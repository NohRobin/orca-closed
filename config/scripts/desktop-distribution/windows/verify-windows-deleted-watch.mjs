// Runs Orca's folder watchers in the shipped Electron, deletes what they watch and measures the CPU:
// the loop this guards against is libuv's, which the unit tests' Bun runtime doesn't have.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runProcess } from '@orca/process-host'
import { build } from 'esbuild'

const root = resolve(import.meta.dirname, '../../../..')
const electron = createRequire(join(root, 'package.json'))('electron')

const probe = `
import { mkdirSync, mkdtempSync, rmSync, watch } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { watchForPathAvailability } from './src/main/filesystem/path-availability-watch'
import { watchHostTerminalPolicy } from './src/main/daemon/admission/host-terminal-policy-watch'
import { watchWindowsInstallLock } from './src/main/orcad/browser-providers/windows-install-lock-watch'
import { watchWindowsRuntimeFileExplorer } from './src/main/runtime/files/watch/windows-file-watch'

const MEASURE_MS = 3000
const MAX_CPU_PERCENT = 25
const explorerSaw = []
const watchers = {
  'unguarded fs.watch (for comparison)': (dir) => {
    const watcher = watch(dir, { persistent: false }, () => {})
    watcher.on('error', () => {})
    return () => watcher.close()
  },
  'missing path': (dir) => watchForPathAvailability(join(dir, 'missing'), () => {}),
  'terminal policy': (dir) => {
    const watcher = watchHostTerminalPolicy(join(dir, 'policy.json'), () => {})
    watcher.ensureDirectWatch()
    return () => watcher.dispose()
  },
  'install lock': async (dir) =>
    (await watchWindowsInstallLock(join(dir, 'install.lock'), () => {}, () => {})) ?? (() => {}),
  'file explorer': (dir) =>
    watchWindowsRuntimeFileExplorer(
      dir,
      (events) => explorerSaw.push(...events.map((event) => event.kind)),
      (error) => explorerSaw.push(error.message)
    )
}

let failed = false
for (const [name, start] of Object.entries(watchers)) {
  const base = mkdtempSync(join(tmpdir(), 'orca-deleted-watch-'))
  const dir = join(base, 'watched')
  mkdirSync(dir)
  const stop = await start(dir)
  await delay(500)
  rmSync(dir, { recursive: true, force: true })
  await delay(500)
  const before = process.cpuUsage()
  await delay(MEASURE_MS)
  const used = process.cpuUsage(before)
  const percent = Math.round((used.user + used.system) / 10 / MEASURE_MS)
  const compared = name.startsWith('unguarded')
  const ok = compared || percent <= MAX_CPU_PERCENT
  failed ||= !ok
  console.log((compared ? 'INFO' : ok ? 'PASS' : 'FAIL') + ' ' + name + ': ' + percent + '% CPU after deletion')
  await stop()
  rmSync(base, { recursive: true, force: true })
}
const told = explorerSaw.slice(-2).join(', ') === 'overflow, File watcher root was deleted'
if (process.platform === 'win32') {
  failed ||= !told
  console.log((told ? 'PASS' : 'FAIL') + ' file explorer reported the deletion: ' + explorerSaw.join(', '))
}
console.log('Electron ' + process.versions.electron + ', libuv ' + process.versions.uv)
process.exit(failed ? 1 : 0)
`

const work = await mkdtemp(join(tmpdir(), 'orca-deleted-watch-bundle-'))
try {
  const bundle = join(work, 'probe.mjs')
  const { outputFiles } = await build({
    stdin: { contents: probe, resolveDir: root, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    external: ['electron'],
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"
    },
    logLevel: 'error',
    write: false
  })
  await writeFile(bundle, outputFiles[0].contents)
  const result = await runProcess({
    program: electron,
    args: [bundle],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    timeoutMs: 60_000
  })
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  process.exitCode = result.code === 0 ? 0 : 1
} finally {
  await rm(work, { recursive: true, force: true })
}
