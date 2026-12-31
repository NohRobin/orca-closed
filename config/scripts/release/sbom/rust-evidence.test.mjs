import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { rustRuntimePackages } from './rust-evidence.mjs'

function makeCargoGraph() {
  return {
    packages: [
      {
        id: 'demo-crate 1.2.3',
        name: 'demo-crate',
        version: '1.2.3',
        license: 'MIT',
        targets: [{ kind: ['bin'] }]
      },
      {
        id: 'runtime-dep 0.4.0',
        name: 'runtime-dep',
        version: '0.4.0',
        license: 'Apache-2.0',
        targets: [{ kind: ['lib'] }]
      },
      {
        id: 'macro-dep 0.9.0',
        name: 'macro-dep',
        version: '0.9.0',
        license: 'MIT',
        targets: [{ kind: ['proc-macro'] }]
      }
    ],
    resolve: {
      root: 'demo-crate 1.2.3',
      nodes: [
        {
          id: 'demo-crate 1.2.3',
          deps: [
            { pkg: 'runtime-dep 0.4.0', dep_kinds: [{ kind: null }] },
            { pkg: 'macro-dep 0.9.0', dep_kinds: [{ kind: null }] }
          ]
        },
        { id: 'runtime-dep 0.4.0', deps: [] },
        { id: 'macro-dep 0.9.0', deps: [] }
      ]
    }
  }
}

describe('rustRuntimePackages', () => {
  it('accepts CRLF Cargo.lock files and skips proc-macro dependencies', () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-rust-evidence-'))
    try {
      const crateDir = join(root, 'native', 'demo-crate')
      mkdirSync(crateDir, { recursive: true })
      const crlfLock = [
        'version = 3',
        '',
        '[[package]]',
        'name = "demo-crate"',
        'version = "1.2.3"',
        '',
        '[[package]]',
        'name = "runtime-dep"',
        'version = "0.4.0"',
        ''
      ].join('\r\n')
      writeFileSync(join(crateDir, 'Cargo.lock'), crlfLock, 'utf8')

      const packages = rustRuntimePackages('demo-crate', root, 'x86_64-pc-windows-msvc', () =>
        JSON.stringify(makeCargoGraph())
      )

      expect(packages).toEqual([
        { name: 'demo-crate', version: '1.2.3', license: 'MIT' },
        { name: 'runtime-dep', version: '0.4.0', license: 'Apache-2.0' }
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a runtime dependency absent from Cargo.lock', () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-rust-evidence-'))
    try {
      const crateDir = join(root, 'native', 'demo-crate')
      mkdirSync(crateDir, { recursive: true })
      writeFileSync(
        join(crateDir, 'Cargo.lock'),
        'version = 3\r\n\r\n[[package]]\r\nname = "demo-crate"\r\nversion = "1.2.3"\r\n',
        'utf8'
      )

      expect(() =>
        rustRuntimePackages('demo-crate', root, 'x86_64-pc-windows-msvc', () =>
          JSON.stringify(makeCargoGraph())
        )
      ).toThrow('Cargo runtime package is missing from the lockfile for demo-crate')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
