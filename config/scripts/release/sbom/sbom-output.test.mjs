import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assertPublicText, outputs, renderNotes, writeOutputs } from './sbom-output.mjs'

describe('sbom-output assertPublicText and writeOutputs', () => {
  it('allows Windows DLL 4-part versions and prerelease versions in JSON, CSV, and Markdown outputs', () => {
    const out = mkdtempSync(join(tmpdir(), 'orca-sbom-output-'))
    try {
      const bom = {
        bomFormat: 'CycloneDX',
        specVersion: '1.6',
        components: [
          {
            type: 'file',
            'bom-ref': 'file:abc123',
            name: 'd3dcompiler_47.dll',
            version: '10.0.226.1',
            purl: 'pkg:generic/d3dcompiler_47.dll@10.0.226.1',
            hashes: [{ alg: 'SHA-256', content: '0'.repeat(64) }],
            properties: [
              { name: 'orca:location', value: 'd3dcompiler_47.dll' },
              { name: 'orca:evidence', value: 'Executable version string' }
            ]
          },
          {
            type: 'library',
            'bom-ref': 'npm:sample-pkg@1.0.0-alpha.rc',
            name: 'sample-pkg',
            version: '1.0.0-alpha.rc',
            purl: 'pkg:npm/sample-pkg@1.0.0-alpha.rc',
            licenses: [{ license: { name: 'MIT' } }],
            properties: [
              { name: 'orca:location', value: 'resources/app.asar/out/main/main-runtime.js' },
              { name: 'orca:evidence', value: 'Build graph matched to packaged SHA-256' }
            ]
          },
          {
            type: 'file',
            'bom-ref': 'file:chunk1',
            name: 'workspace-port-localhost-label-selector-u7jGRZMz.js',
            hashes: [{ alg: 'SHA-256', content: '1'.repeat(64) }],
            properties: [
              {
                name: 'orca:location',
                value:
                  'resources/app.asar/out/renderer/assets/workspace-port-localhost-label-selector-u7jGRZMz.js'
              },
              { name: 'orca:evidence', value: 'Packaged executable bytes' }
            ]
          },
          {
            type: 'file',
            'bom-ref': 'file:chunk2',
            name: 'runtime-task-folder-client-B7SMOSXO.js',
            hashes: [{ alg: 'SHA-256', content: '2'.repeat(64) }],
            properties: [
              {
                name: 'orca:location',
                value:
                  'resources/app.asar/out/renderer/assets/runtime-task-folder-client-B7SMOSXO.js'
              },
              { name: 'orca:evidence', value: 'Packaged executable bytes' }
            ]
          },
          {
            type: 'application',
            'bom-ref': 'generic:Orca@10.0.226.1',
            name: 'Orca',
            version: '10.0.226.1',
            purl: 'pkg:generic/orca@10.0.226.1',
            licenses: [{ license: { name: 'MIT' } }],
            properties: []
          }
        ]
      }
      const notes = renderNotes(bom.components, false)
      writeOutputs(out, bom, notes)

      expect(readFileSync(join(out, outputs.json), 'utf8')).toContain('"version": "10.0.226.1"')
      expect(readFileSync(join(out, outputs.csv), 'utf8')).toContain('"10.0.226.1"')
      expect(readFileSync(join(out, outputs.csv), 'utf8')).toContain(
        'pkg:npm/sample-pkg@1.0.0-alpha.rc'
      )
      expect(readFileSync(join(out, outputs.notes), 'utf8')).toContain('| 기반 Orca | 10.0.226.1 |')
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })

  it('still blocks private IPs, localhost, internal hosts, secrets, and real email addresses', () => {
    expect(() => assertPublicText('http://localhost:3000')).toThrow('privacy check 3')
    expect(() => assertPublicText('http://10.1.2.3:8080')).toThrow('privacy check 3')
    expect(() => assertPublicText('192.168.1.10')).toThrow('privacy check 3')
    expect(() => assertPublicText('172.16.0.5')).toThrow('privacy check 3')
    expect(() => assertPublicText('127.0.0.1')).toThrow('privacy check 3')
    expect(() => assertPublicText('http://user@10.1.2.3')).toThrow('privacy check 3')
    expect(() => assertPublicText('"orca:location": "10.0.226.1/d3dcompiler_47.dll"')).toThrow(
      'privacy check 3'
    )
    expect(() => assertPublicText('user@company.local')).toThrow('privacy check 2')
    expect(() => assertPublicText('user@example.com')).toThrow('privacy check 4')
    expect(() => assertPublicText('sk-proj-1234567890abcdef')).toThrow('privacy check 5')
    expect(() => assertPublicText('ghp_1234567890abcdef')).toThrow('privacy check 5')
  })
})
