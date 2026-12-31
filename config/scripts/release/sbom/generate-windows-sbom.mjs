import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { packageIdentity, readJson, sha256 } from './bundle-evidence.mjs'
import { rustRuntimePackages, windowsRustBinaries } from './rust-evidence.mjs'
import { renderNotes, writeOutputs } from './sbom-output.mjs'
import {
  archiveFiles,
  binaryString,
  desktopRuntime,
  fileHash,
  isExecutable,
  nsisToolset,
  packageLocation,
  peVersion,
  readHeader,
  shippedTrees,
  unpackInstaller,
  walk,
  windowsRuntime
} from './windows-inventory.mjs'
import { resolve7zaPath } from '../../archives/seven-zip/resolve-7za-path.mjs'

const { values } = parseArgs({
  options: {
    installer: { type: 'string' },
    output: { type: 'string' },
    'full-7zip': { type: 'string' },
    'tool-root': { type: 'string', default: '.' },
    'source-root': { type: 'string', default: '.' },
    'runtime-reference': { type: 'string' },
    'ripgrep-package': { type: 'string' }
  }
})

assert(
  values.installer && values.output && values['full-7zip'],
  'Expected --installer, --output and --full-7zip'
)
const historical = Boolean(values['runtime-reference'])
assert(historical || process.platform === 'win32', 'Runtime validation requires Windows')
const require = createRequire(resolve(values['tool-root'], 'package.json'))
const builderRequire = createRequire(require.resolve('app-builder-lib/package.json'))
const asar = builderRequire('@electron/asar')
const sourceRoot = resolve(values['source-root'])
const sourceRequire = createRequire(join(sourceRoot, 'package.json'))
const install = resolve(values.installer)
const out = resolve(values.output)
const sevenZip = await resolve7zaPath()
const nsis = nsisToolset(require)
const ripgrepRoot = values['ripgrep-package']
  ? resolve(values['ripgrep-package'])
  : !historical && dirname(dirname(sourceRequire.resolve('@vscode/ripgrep-universal')))
const ripgrepPackage = ripgrepRoot && readJson(join(ripgrepRoot, 'package.json'))
const evidenceDir = join(sourceRoot, 'out', '.sbom-evidence')
const evidenceFiles = new Map()

if (!historical) {
  for (const file of readdirSync(evidenceDir)) {
    const key = /^([a-f0-9]{64})-[a-f0-9]{64}\.json$/.exec(file)?.[1]
    if (key) {
      const paths = evidenceFiles.get(key) ?? []
      paths.push(join(evidenceDir, file))
      evidenceFiles.set(key, paths)
    }
  }
}

const components = new Map()
const relations = new Map()
const seenBundleAreas = new Set()

function component({
  type = 'library',
  name,
  version,
  license,
  ecosystem = 'generic',
  qualifier = '',
  location,
  evidence,
  hash
}) {
  if (
    location &&
    (!/^[a-z0-9_@.!+()$ /-]+$/i.test(location) ||
      location.startsWith('/') ||
      location.split('/').some((part) => part === '..'))
  ) {
    throw new Error('Invalid public inventory location')
  }
  const ref =
    hash && type === 'file'
      ? `file:${sha256(location)}`
      : `${ecosystem}:${name}@${version ?? 'unknown'}${qualifier}`
  let entry = components.get(ref)
  if (!entry) {
    const purlName =
      ecosystem === 'generic'
        ? name
            .toLowerCase()
            .replace(/[^a-z0-9._-]+/g, '-')
            .replace(/-$/, '')
        : name.toLowerCase().split('/').map(encodeURIComponent).join('/')
    const purl = version
      ? `pkg:${ecosystem}/${purlName}@${encodeURIComponent(version)}${qualifier}`
      : undefined
    entry = {
      type,
      'bom-ref': ref,
      name,
      version,
      purl,
      ...(license ? { licenses: [{ license: { name: license } }] } : {}),
      ...(hash ? { hashes: [{ alg: 'SHA-256', content: hash }] } : {}),
      properties: []
    }
    components.set(ref, entry)
  }
  for (const [key, value] of [
    ['orca:location', location],
    ['orca:evidence', evidence]
  ]) {
    if (value && !entry.properties.some((prop) => prop.name === key && prop.value === value)) {
      entry.properties.push({ name: key, value })
    }
  }
  return ref
}

function relate(from, to) {
  const dependencies = relations.get(from) ?? new Set()
  dependencies.add(to)
  relations.set(from, dependencies)
}

function npmPackage(pkg, location, evidence = 'Packaged npm manifest') {
  const identity = packageIdentity(pkg)
  if (identity?.name === '@anthropic-ai/claude-agent-sdk' && !identity.license) {
    identity.license = 'Anthropic license (see packaged LICENSE.md)'
  }
  return identity && component({ ...identity, ecosystem: 'npm', location, evidence })
}

function recordBundle(location, hash) {
  for (const path of evidenceFiles.get(hash) ?? []) {
    const section =
      /^resources\/app\.asar(?:\.unpacked)?\/out\/(main|renderer|preload)\//.exec(location)?.[1] ??
      /^resources\/(orcad-template|relay)\//.exec(location)?.[1]
    if (section) {
      seenBundleAreas.add(section)
    }
    for (const pkg of readJson(path)) {
      npmPackage(pkg, location, 'Build graph matched to packaged SHA-256')
    }
  }
}

function scanTree(entries, prefix = '', rust = new Map()) {
  const foundPackages = new Map()
  const files = [...entries]
  for (const item of files.filter(({ location }) => packageLocation(location))) {
    const location = prefix + item.location
    const bytes = item.read?.() ?? readFileSync(item.path)
    const ref = npmPackage(JSON.parse(bytes), location)
    if (ref) {
      foundPackages.set(location.slice(0, -'package.json'.length), ref)
      const record = components.get(ref)
      const content = sha256(bytes)
      if (
        !record.properties.some(
          ({ name, value }) => name === 'orca:manifest-sha256' && value === content
        )
      ) {
        record.properties.push({ name: 'orca:manifest-sha256', value: content })
      }
    }
  }
  const packageDirs = [...foundPackages.keys()].sort((a, b) => b.length - a.length)
  for (const item of files) {
    const location = prefix + item.location
    const name = basename(location)
    const softwareBinary = /^(?:Orca\.exe|agent-browser.*\.exe|rg(?:\.exe)?|node)$/i.test(name)
    const resourceBundle =
      /\.(?:js|mjs|cjs|css)$/.test(name) &&
      /^resources\/(?:app\.asar(?:\.unpacked)?\/out\/(?:preload|main|renderer)|relay|orcad-template)\//.test(
        location
      )
    const pdf = /^pdf\.worker.*\.mjs$/.test(name)
    const header = item.path ? readHeader(item.path) : item.read().subarray(0, 4)
    const executable = isExecutable(location, header)
    if (!executable && !resourceBundle && !softwareBinary) {
      continue
    }
    const pe = header.toString('latin1').startsWith('MZ')
    const bytes =
      pdf || softwareBinary || pe || item.read
        ? (item.read?.() ?? readFileSync(item.path))
        : undefined
    const hash = bytes ? sha256(bytes) : fileHash(item.path)
    if (resourceBundle) {
      recordBundle(location, hash)
    }
    if (pdf) {
      const version = /pdfjsVersion\s*=\s*(\d+\.\d+\.\d+)/.exec(bytes.toString('utf8'))?.[1]
      if (version) {
        npmPackage(
          { name: 'pdfjs-dist', version, license: 'Apache-2.0' },
          location,
          'PDF.js worker version banner'
        )
      }
    }
    if (
      !executable &&
      !(resourceBundle && (evidenceFiles.has(hash) || !location.includes('app.asar')))
    ) {
      continue
    }
    const owner = packageDirs.find((path) => location.startsWith(path))
    const parent = foundPackages.get(owner)
    const cratePackages = rust.get(location)
    const crate = cratePackages?.[0]
    const agentBrowser = /^agent-browser.*\.exe$/.test(name)
    const rg = /^rg(?:\.exe)?$/.test(name)
    const rgVersion =
      rg &&
      (/^resources\/ripgrep\/win32-x64\/rg\.exe$/.test(location) && !historical
        ? /^ripgrep (\d+\.\d+\.\d+)/.exec(
            execFileSync(item.path, ['--version'], {
              encoding: 'utf8',
              windowsHide: true,
              timeout: 15_000
            })
          )?.[1]
        : binaryString(bytes, /(\d+\.\d+\.\d+)[a-f0-9]{10} \(rev /g))
    const embeddedVersion = agentBrowser
      ? binaryString(bytes, /agent-browser (\d+\.\d+\.\d+)/g)
      : bytes && pe
        ? peVersion(bytes)
        : undefined
    const version = crate?.version ?? (rgVersion || embeddedVersion)
    const file = component({
      type: 'file',
      name,
      version,
      hash,
      location,
      license: crate?.license ?? (crate ? 'MIT' : undefined),
      evidence: crate
        ? 'Target-filtered Cargo.lock'
        : version
          ? 'Executable version string'
          : 'Packaged executable bytes'
    })
    if (parent) {
      relate(file, parent)
    }
    if (agentBrowser) {
      assert(embeddedVersion, 'Unable to read the bundled agent-browser version')
      relate(
        file,
        npmPackage(
          { name: 'agent-browser', version: embeddedVersion, license: 'Apache-2.0' },
          location,
          'Executable version string'
        )
      )
    }
    if (rg) {
      relate(
        file,
        component({
          type: 'application',
          name: 'ripgrep',
          version: rgVersion,
          license: 'MIT OR Unlicense',
          location,
          evidence: rgVersion ? 'Binary release string' : 'Packaged platform binary'
        })
      )
      const path = /^resources\/ripgrep\/([a-z0-9-]+\/rg(?:\.exe)?)$/.exec(location)?.[1]
      if (path && ripgrepRoot && fileHash(join(ripgrepRoot, 'bin', path)) === hash) {
        const ref = npmPackage(
          ripgrepPackage,
          location,
          'Binary matched to npm distribution by SHA-256'
        )
        if (ref) {
          relate(file, ref)
        }
      }
    }
    for (const cratePackage of cratePackages ?? []) {
      relate(
        file,
        component({
          ...cratePackage,
          license: cratePackage.license ?? (cratePackage === crate ? 'MIT' : undefined),
          ecosystem: 'cargo',
          location,
          evidence: 'Target-filtered Cargo.lock'
        })
      )
    }
  }
}

async function runtimeComponents(payload) {
  const exe = join(payload, 'Orca.exe')
  const versions = await windowsRuntime(
    exe,
    historical ? readJson(resolve(values['runtime-reference'])) : undefined,
    builderRequire
  )
  if (!historical) {
    const buildVersions = await windowsRuntime(sourceRequire('electron'), undefined, builderRequire)
    assert.deepEqual(
      versions,
      buildVersions,
      'Packaged Electron runtime versions differ from the build Electron'
    )
  }
  const hash = fileHash(exe)
  const runtimeRefs = Object.entries(desktopRuntime).map(([key, [name, license]]) => {
    assert.match(versions[key], /^\d+(?:\.\d+){2,3}(?:[-+][a-z0-9.]+)?$/i)
    return component({
      name,
      license,
      ecosystem: key === 'electron' ? 'npm' : 'generic',
      version: versions[key],
      location: 'Orca.exe',
      evidence: historical
        ? 'Embedded version checked against Electron release manifest'
        : 'Packaged process.versions'
    })
  })
  const electron = components.get(runtimeRefs[0])
  electron.hashes = [{ alg: 'SHA-256', content: hash }]
  // npm purls are case-sensitive.
  electron.purl = `pkg:npm/electron@${versions.electron}`
  for (const ref of runtimeRefs.slice(1)) {
    relate(runtimeRefs[0], ref)
  }
  return versions
}

const scratch = mkdtempSync(join(tmpdir(), 'orca-sbom-'))
try {
  const { payload, setup, major } = unpackInstaller(
    sevenZip,
    resolve(values['full-7zip']),
    install,
    scratch
  )
  assert.equal(
    nsis.bundle.split('.')[0],
    major,
    'Detected NSIS major version differs from build toolset'
  )
  const asarPath = join(payload, 'resources', 'app.asar')
  const app = JSON.parse(asar.extractFile(asarPath, 'package.json'))
  const { version: base } = packageIdentity(app)
  assert.match(app.releaseVersion, /^\d+\.\d+\.\d+-closed\.\d+$/)
  const subject = {
    type: 'application',
    name: 'Orca Windows x64',
    version: app.releaseVersion,
    'bom-ref': `orca-windows-x64@${app.releaseVersion}`,
    purl: `pkg:generic/orca-windows-x64@${app.releaseVersion}`,
    hashes: [{ alg: 'SHA-256', content: fileHash(install) }]
  }
  component({
    type: 'application',
    name: 'Orca',
    version: base,
    license: 'MIT',
    location: 'resources/app.asar/package.json',
    evidence: 'Packaged Orca manifest'
  })
  component({
    type: 'application',
    name: 'NSIS',
    version: nsis.bundle,
    license: 'Zlib',
    location: basename(install),
    hash: subject.hashes[0].content,
    evidence: 'NSIS archive and electron-builder toolset'
  })
  component({
    name: 'nsis-resources',
    version: nsis.resources,
    location: 'installer/',
    evidence: 'electron-builder toolset'
  })
  await runtimeComponents(payload)

  const rust = new Map()
  const crates = new Map()
  function recordRust(location, crate, target) {
    if (!existsSync(join(payload, location))) {
      return
    }
    const key = `${crate}:${target}`
    if (!crates.has(key)) {
      crates.set(key, rustRuntimePackages(crate, sourceRoot, target))
    }
    rust.set(location, crates.get(key))
  }
  for (const [name, crate] of windowsRustBinaries) {
    recordRust(`resources/bin/${name}`, crate, 'x86_64-pc-windows-msvc')
  }
  const targets = join(payload, 'resources', 'orcad-template', 'targets')
  for (const target of readdirSync(targets)) {
    const linux = /^linux-(x64|arm64)-(glibc|musl)(?:-.*)?$/.exec(target)
    if (linux) {
      const arch = linux[1] === 'x64' ? 'x86_64' : 'aarch64'
      const libc = linux[2] === 'glibc' ? 'gnu' : 'musl'
      recordRust(
        `resources/orcad-template/targets/${target}/bin/orca-terminal-host`,
        'orca-terminal-host',
        `${arch}-unknown-linux-${libc}`
      )
    }
  }
  for (const { root, prefix, runtime } of shippedTrees(payload, setup, scratch)) {
    scanTree(walk(root), prefix, rust)
    if (runtime) {
      component({
        type: 'file',
        name: basename(runtime.archive),
        version: runtime.version,
        license: 'MIT',
        location: prefix.slice(0, -2),
        hash: fileHash(runtime.archive),
        evidence: 'Packaged Node runtime archive'
      })
      component({
        type: 'application',
        name: 'Node.js (Linux)',
        version: runtime.version,
        license: 'MIT',
        qualifier: `?arch=${/-(x64|arm64)\.tar\./.exec(runtime.archive)[1]}&os=linux`,
        location: prefix,
        hash: runtime.hash,
        evidence: 'Archive filename, Node version header and binary'
      })
    }
  }
  scanTree(archiveFiles(asar, asarPath))
  if (!historical) {
    for (const area of ['main', 'renderer', 'preload', 'orcad-template', 'relay']) {
      assert(seenBundleAreas.has(area), `Missing matching bundle evidence for ${area}`)
    }
    // The target template stages just the library's JS and addon; it strips the npm manifest.
    for (const [name, file] of [
      ['node-pty', 'node_modules/node-pty/build/Release/pty.node'],
      ['@parcel/watcher', 'node_modules/@parcel/watcher/watcher.node']
    ]) {
      for (const target of readdirSync(targets)) {
        if (existsSync(join(targets, target, file))) {
          npmPackage(
            readJson(sourceRequire.resolve(`${name}/package.json`)),
            `resources/orcad-template/targets/${target}/${file}`,
            'Packaged addon with build package metadata'
          )
        }
      }
    }
  }

  const list = [...components.values()].sort((a, b) =>
    a['bom-ref'].localeCompare(b['bom-ref'], 'en')
  )
  const bom = {
    $schema: 'http://cyclonedx.org/schema/bom-1.6.schema.json',
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    version: 1,
    metadata: { component: subject },
    components: list,
    compositions: [{ aggregate: 'incomplete', assemblies: [subject['bom-ref']] }],
    dependencies: [
      { ref: subject['bom-ref'], dependsOn: list.map((item) => item['bom-ref']) },
      ...[...relations.entries()].map(([ref, deps]) => ({ ref, dependsOn: [...deps].sort() }))
    ]
  }
  writeOutputs(out, bom, renderNotes(list, historical))
  console.log(`Wrote ${list.length} components for ${app.releaseVersion}`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
