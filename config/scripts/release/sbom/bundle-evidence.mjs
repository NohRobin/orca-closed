import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function packageIdentity({ name, version, license }) {
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name) || typeof name !== 'string') {
    return null
  }
  if (typeof version !== 'string' || !/^\d+[a-z0-9.+_-]{0,99}$/i.test(version)) {
    return null
  }
  // License notices sometimes contain URLs or arbitrary prose. Export SPDX-like identifiers only.
  const spdx =
    typeof license === 'string' &&
    /^(?:[a-z0-9][a-z0-9.+-]*|[()])(?:[ ()a-z0-9.+-])*$/i.test(license) &&
    !/[a-z0-9] [a-z0-9]/i.test(license.replace(/ (?:AND|OR|WITH) /g, ''))
      ? license
      : undefined
  return { name, version, license: spdx }
}

function packageForInput(input) {
  const path = input.replaceAll('\\', '/').replace(/^\0+/, '').split('?')[0]
  const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/@][^/]*)\//g
  const last = Array.from(path.matchAll(match)).at(-1)
  if (!last || last[1].startsWith('.')) {
    return null
  }
  const root = path.slice(0, last.index + last[0].length).replace(/^[a-z-]+:(?!\/)/i, '')
  const manifestPath = resolve(root, 'package.json')
  return existsSync(manifestPath) ? packageIdentity(readJson(manifestPath)) : null
}

export function writeBundleEvidence(bytes, inputs) {
  if (process.env.ORCA_COLLECT_SBOM !== '1') {
    return
  }
  const packages = new Map()
  for (const input of inputs) {
    const pkg = packageForInput(input)
    if (pkg) {
      packages.set(`${pkg.name}@${pkg.version}`, pkg)
    }
  }
  const dir = resolve('out', '.sbom-evidence')
  mkdirSync(dir, { recursive: true })
  const hash = sha256(bytes)
  const content = JSON.stringify([...packages.values()])
  // Parallel server target builds can emit the same bytes. Keep each independent graph.
  writeFileSync(join(dir, `${hash}-${sha256(content)}.json`), content)
}

export function recordEsbuildEvidence(result) {
  if (process.env.ORCA_COLLECT_SBOM !== '1') {
    return result
  }
  for (const [output, { inputs }] of Object.entries(result.metafile.outputs)) {
    writeBundleEvidence(
      readFileSync(output),
      Object.keys(inputs).filter((input) => inputs[input].bytesInOutput > 0)
    )
  }
  return result
}
