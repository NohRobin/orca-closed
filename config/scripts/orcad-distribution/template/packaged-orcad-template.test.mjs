import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const {
  assertOrcadTemplateBuilt,
  orcadTemplateMacEntitlements
} = require('./packaged-orcad-template.cjs')

const ENTITLEMENTS = '/repo/resources/build/entitlements.mac.plist'
const TEMPLATE_DIR = join('/app/Contents/Resources', 'orcad-template')

describe('orcadTemplateMacEntitlements', () => {
  it('gives the orcad server binary the app entitlements', () => {
    const orcad = join(TEMPLATE_DIR, 'targets', 'darwin-arm64', 'orcad')
    expect(orcadTemplateMacEntitlements(orcad, ENTITLEMENTS)).toBe(ENTITLEMENTS)
  })

  it('signs other template binaries with default entitlements', () => {
    for (const path of [
      join('/app/Contents/Resources', 'ripgrep', 'darwin-arm64', 'rg'),
      join(TEMPLATE_DIR, 'targets', 'darwin-x64', 'orcad-browser'),
      join(TEMPLATE_DIR, 'targets', 'darwin-x64', 'orcad.node'),
      join(TEMPLATE_DIR, 'orcad', 'addon.node')
    ]) {
      expect(orcadTemplateMacEntitlements(path, ENTITLEMENTS)).toBeUndefined()
    }
  })
})

describe('assertOrcadTemplateBuilt', () => {
  it('stops a release that lacks the remote server files or the Node they run on', () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'orca-template-required-'))
    const release = () => assertOrcadTemplateBuilt(projectDir, { ORCA_REQUIRE_ORCAD_TEMPLATE: '1' })
    try {
      expect(release).toThrow(/orcad-template\.json is missing/)
      mkdirSync(join(projectDir, 'out', 'orcad-template'), { recursive: true })
      writeFileSync(join(projectDir, 'out', 'orcad-template', 'orcad-template.json'), '{}')
      expect(release).toThrow(
        /node-v[\d.]+-linux-x64\.tar\.gz is missing or is not the pinned Node/
      )
      expect(() => assertOrcadTemplateBuilt(projectDir, {})).not.toThrow()
    } finally {
      rmSync(projectDir, { recursive: true, force: true })
    }
  })
})
