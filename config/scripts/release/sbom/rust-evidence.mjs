import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { packageIdentity } from './bundle-evidence.mjs'
import { command } from './windows-inventory.mjs'

export const windowsRustBinaries = new Map([
  ['orca.exe', 'windows-cli-launcher'],
  ['orca-administrator-restart.exe', 'windows-cli-launcher'],
  ['orca-agent-hook.exe', 'windows-agent-hook'],
  ['orca-sidecar.exe', 'orca-sidecar'],
  ['orca-terminal-host.exe', 'orca-terminal-host']
])

export function rustRuntimePackages(
  crate,
  sourceRoot,
  target = 'x86_64-pc-windows-msvc',
  run = command
) {
  const manifest = join(sourceRoot, 'native', crate, 'Cargo.toml')
  const lockPath = join(sourceRoot, 'native', crate, 'Cargo.lock')
  if (!existsSync(lockPath)) {
    throw new Error(`Missing lockfile for ${crate}`)
  }
  const lock = readFileSync(lockPath, 'utf8').replaceAll('\r\n', '\n')
  const graph = JSON.parse(
    run('cargo', [
      'metadata',
      '--format-version',
      '1',
      '--locked',
      '--filter-platform',
      target,
      '--manifest-path',
      manifest
    ])
  )
  const packages = new Map(graph.packages.map((pkg) => [pkg.id, pkg]))
  const resolved = new Map(graph.resolve.nodes.map((node) => [node.id, node]))
  const visited = new Map()

  function visit(id) {
    const pkg = packages.get(id)
    if (visited.has(id) || pkg.targets.some(({ kind }) => kind.includes('proc-macro'))) {
      return
    }
    const identity = packageIdentity(pkg)
    if (
      !identity ||
      !lock.includes(`\nname = "${identity.name}"\nversion = "${identity.version}"\n`)
    ) {
      throw new Error(`Cargo runtime package is missing from the lockfile for ${crate}`)
    }
    visited.set(id, identity)
    for (const dependency of resolved.get(id).deps) {
      if (dependency.dep_kinds.some(({ kind }) => kind === null)) {
        visit(dependency.pkg)
      }
    }
  }

  visit(graph.resolve.root)
  return [...visited.values()]
}
