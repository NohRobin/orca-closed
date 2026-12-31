import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  rmSync
} from 'node:fs'
import { join, relative, sep } from 'node:path'
import { sha256 } from './bundle-evidence.mjs'

export function command(program, args, options = {}) {
  return execFileSync(program, args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
    timeout: 180_000,
    ...options
  })
}

export function fileHash(path) {
  const fd = openSync(path, 'r')
  const hash = createHash('sha256')
  const block = Buffer.allocUnsafe(1024 * 1024)
  try {
    let size
    while ((size = readSync(fd, block)) > 0) {
      hash.update(block.subarray(0, size))
    }
    return hash.digest('hex')
  } finally {
    closeSync(fd)
  }
}

export function* walk(root, current = root) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const path = join(current, entry.name)
    if (entry.isDirectory()) {
      yield* walk(root, path)
    } else if (entry.isFile()) {
      yield { path, location: relative(root, path).split(sep).join('/') }
    }
  }
}

export function* archiveFiles(asar, path) {
  for (const key of asar.listPackage(path)) {
    const internal = key.replace(/^[\\/]+/, '')
    const entry = asar.statFile(path, internal, false)
    if (!entry.files && !entry.link && !entry.unpacked) {
      yield {
        location: `resources/app.asar/${internal.replaceAll('\\', '/')}`,
        read: () => asar.extractFile(path, internal)
      }
    }
  }
}

export function isExecutable(location, header) {
  return (
    /\.(?:node|exe|dll|wasm|ps1|cmd|bat|sh|py|so|mjs|cjs)$/i.test(location) ||
    /^(?:2321|4d5a|7f454c46|0061736d|feedface|feedfacf|cefaedfe|cffaedfe|cafebabe|bebafeca)/.test(
      header.toString('hex')
    )
  )
}

export function readHeader(path) {
  const fd = openSync(path, 'r')
  try {
    const header = Buffer.alloc(4)
    return header.subarray(0, readSync(fd, header))
  } finally {
    closeSync(fd)
  }
}

export function peVersion(bytes) {
  // VS_VERSION_INFO stores textual FileVersion in UTF-16 LE at either byte alignment.
  for (const offset of [0, 1]) {
    const text = bytes.subarray(offset).toString('utf16le')
    const version = /FileVersion\0\0?(\d+(?:\.\d+){1,3})(?:\0| |$)/.exec(text)?.[1]
    if (version) {
      return version
    }
  }
  return undefined
}

export function binaryString(bytes, pattern) {
  const matches = new Set([...bytes.toString('latin1').matchAll(pattern)].map((match) => match[1]))
  return matches.size === 1 ? matches.values().next().value : undefined
}

export const desktopRuntime = {
  electron: ['Electron', 'MIT'],
  chrome: ['Chromium', 'BSD-3-Clause'],
  node: ['Node.js (Electron)', 'MIT'],
  v8: ['V8', 'BSD-3-Clause']
}

export async function windowsRuntime(path, offlineReference, require) {
  if (!offlineReference) {
    const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses')
    const { FuseState } = require('@electron/fuses/dist/constants.js')
    const fuses = await getCurrentFuseWire(path)
    if (fuses[FuseV1Options.RunAsNode] !== FuseState.ENABLE) {
      throw new Error('Cannot probe Electron without the RunAsNode fuse enabled')
    }
    const versions = JSON.parse(
      command(path, ['-p', 'JSON.stringify(process.versions)'], {
        env: {
          ...process.env,
          NODE_OPTIONS: '',
          ORCA_BACKGROUND_LAUNCH: '1',
          ELECTRON_RUN_AS_NODE: '1'
        }
      }).trim()
    )
    return Object.fromEntries(Object.keys(desktopRuntime).map((key) => [key, versions[key]]))
  }
  const bytes = readFileSync(path)
  const { version: electron, chrome, node, v8 } = offlineReference
  for (const [value, token] of [
    [electron, `Electron/${electron}\0`],
    [chrome, `Chrome/${chrome}\0`],
    [node, `v${node}\0`],
    [v8, `${v8}\0`]
  ]) {
    if (!value || !bytes.includes(token)) {
      throw new Error('Published Electron runtime has no matching embedded version string')
    }
  }
  return { electron, chrome, node, v8 }
}

export function unpackInstaller(sevenZip, fullSevenZip, installer, scratch) {
  const payload = join(scratch, 'payload')
  command(sevenZip, ['x', '-t7z', '-mmt=2', '-y', `-o${payload}`, installer])
  const setup = join(scratch, 'setup')
  const listing = command(fullSevenZip, ['l', '-tNsis', '-slt', installer])
  const major = /^SubType = NSIS-(\d+)/m.exec(listing)?.[1]
  if (!major) {
    throw new Error('Expected an NSIS installer')
  }
  const helperPaths = [...listing.matchAll(/^Path = (.+\.(?:dll|exe))\r?$/gim)]
    .map((match) => match[1].replaceAll('\\', '/'))
    .filter((location) => /^\$(?:PLUGINSDIR|R0)\/[a-z0-9_ .-]+\.(?:dll|exe)$/i.test(location))
  if (!helperPaths.length) {
    throw new Error('Expected NSIS installer helpers')
  }
  command(fullSevenZip, ['x', '-tNsis', '-mmt=2', '-y', `-o${setup}`, installer, ...helperPaths])
  return { payload, setup, major }
}

export function* shippedTrees(payload, setup, scratch) {
  yield { root: payload, prefix: '' }
  yield { root: setup, prefix: 'installer/' }
  const archives = join(payload, 'resources', 'node-runtime-archives')
  for (const file of readdirSync(archives)) {
    const nodeArchive = /^node-v(\d+\.\d+\.\d+)-linux-(x64|arm64)\.tar\.(?:gz|xz)$/.exec(file)
    if (!nodeArchive) {
      throw new Error('Unexpected archive in the bundled Node runtime directory')
    }
    const archive = join(archives, file)
    const root = mkdtempSync(join(scratch, 'node-'))
    const tar =
      process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar'
    // Inventory the CLI targets inside lib/node_modules. Windows lacks the Unix bin symlinks.
    command(tar, [
      '-xf',
      archive,
      '-C',
      root,
      '--exclude',
      '*/bin/corepack',
      '--exclude',
      '*/bin/npm',
      '--exclude',
      '*/bin/npx'
    ])
    const prefix = `resources/node-runtime-archives/${file}!/`
    const runtimeRoot = join(root, file.replace(/\.tar\.(?:gz|xz)$/, ''))
    const executable = join(runtimeRoot, 'bin', 'node')
    const version = nodeArchive[1]
    const header = readFileSync(join(runtimeRoot, 'include', 'node', 'node_version.h'), 'utf8')
    const headerVersion = ['MAJOR', 'MINOR', 'PATCH']
      .map((part) => new RegExp(`^#define NODE_${part}_VERSION (\\d+)`, 'm').exec(header)?.[1])
      .join('.')
    const binary = readFileSync(executable)
    if (version !== headerVersion || !binary.includes(`v${version}\0`)) {
      throw new Error('Bundled Linux Node.js archive, header and binary versions disagree')
    }
    yield { root, prefix, runtime: { archive, version, hash: sha256(binary) } }
    rmSync(root, { recursive: true, force: true })
  }
}

export function nsisToolset(require) {
  const path = require.resolve('app-builder-lib/out/toolsets/windows.js')
  const source = readFileSync(path, 'utf8')
  const bundle = /getBinFromUrl\)\("nsis-([\d.]+)",/.exec(source)?.[1]
  const resources = /getBinFromUrl\)\("nsis-resources-([\d.]+)",/.exec(source)?.[1]
  if (
    !bundle ||
    !resources ||
    process.env.ELECTRON_BUILDER_NSIS_DIR ||
    process.env.ELECTRON_BUILDER_NSIS_RESOURCES_DIR
  ) {
    throw new Error('Cannot identify the NSIS toolset used by this build')
  }
  return { bundle, resources }
}

export function packageLocation(location) {
  return /(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+\/package\.json$/.test(location)
}
