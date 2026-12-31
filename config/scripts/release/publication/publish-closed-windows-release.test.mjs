import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SCRIPT = resolve('config/scripts/release/publication/publish-closed-windows-release.sh')
const VERSION = '1.4.214-closed.13'
const TAG = `v${VERSION}`
const COMMIT = '9f89ba340617d2eada454ceb348135834146b0c8'

function sha256(content) {
  return createHash('sha256').update(content).digest('hex')
}

function createFixture({ notes, initialRelease, tagCommit = '' }) {
  const work = mkdtempSync(join(tmpdir(), 'orca-publish-closed-'))
  const bin = join(work, 'bin')
  const statePath = join(work, 'gh-state.json')
  const callsPath = join(work, 'gh-calls.json')
  mkdirSync(join(work, '.github', 'release-notes'), { recursive: true })
  mkdirSync(join(work, 'dist'), { recursive: true })
  mkdirSync(bin, { recursive: true })

  writeFileSync(join(work, '.github', 'release-notes', `${VERSION}.md`), notes, 'utf8')

  const installer = Buffer.from('fake-installer-bytes')
  const sbomJson = JSON.stringify({
    metadata: {
      component: {
        version: VERSION,
        hashes: [{ alg: 'SHA-256', content: sha256(installer) }]
      }
    }
  })
  const sbomCsv = 'name,version\nOrca,1.4.214\n'
  const componentsMd = '## 구성요소\n\n| 이름 | 버전 |\n| --- | --- |\n| Orca | 1.4.214 |\n'

  writeFileSync(join(work, 'dist', 'orca-windows-setup.exe'), installer)
  writeFileSync(join(work, 'dist', 'orca-windows-sbom.cdx.json'), sbomJson, 'utf8')
  writeFileSync(join(work, 'dist', 'orca-windows-sbom.csv'), sbomCsv, 'utf8')
  writeFileSync(join(work, 'dist', 'orca-windows-components.md'), componentsMd, 'utf8')
  const sums = [
    `${sha256(installer)} *orca-windows-setup.exe`,
    `${sha256(sbomJson)} *orca-windows-sbom.cdx.json`,
    `${sha256(sbomCsv)} *orca-windows-sbom.csv`
  ].join('\n')
  writeFileSync(join(work, 'dist', 'SHA256SUMS.txt'), `${sums}\n`, 'utf8')

  writeFileSync(
    statePath,
    JSON.stringify({
      releases: initialRelease ? [initialRelease] : [],
      nextAssetId: 100,
      assetBytes: {},
      tagCommit
    }),
    'utf8'
  )
  writeFileSync(callsPath, '[]', 'utf8')

  const fakeGh = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const statePath = process.env.FAKE_GH_STATE
const callsPath = process.env.FAKE_GH_CALLS
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
const calls = JSON.parse(fs.readFileSync(callsPath, 'utf8'))
const args = process.argv.slice(2)
calls.push(args)
fs.writeFileSync(callsPath, JSON.stringify(calls, null, 2))
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2))

if (args[0] === 'release' && args[1] === 'create') {
  const tag = args[2]
  const target = args[args.indexOf('--target') + 1]
  const notesArg = args[args.indexOf('--notes') + 1]
  state.releases.push({
    id: 42,
    tag_name: tag,
    draft: true,
    target_commitish: target,
    body: notesArg,
    assets: [],
    html_url: 'https://example.invalid/releases/' + tag
  })
  save()
  process.exit(0)
}

if (args[0] === 'release' && args[1] === 'upload') {
  const tag = args[2]
  const rel = state.releases.find((r) => r.tag_name === tag)
  for (let i = 3; i < args.length; i++) {
    if (args[i] === '--repo') {
      i++
      continue
    }
    const file = args[i]
    const id = state.nextAssetId++
    const name = path.basename(file)
    state.assetBytes[String(id)] = fs.readFileSync(file).toString('base64')
    rel.assets.push({ id, name })
  }
  save()
  process.exit(0)
}

if (args[0] === 'api') {
  let method = 'GET'
  let jqFilter = null
  const fields = {}
  const positional = []
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--paginate') continue
    if (arg === '--method') {
      method = args[++i]
      continue
    }
    if (arg === '-H') {
      i++
      continue
    }
    if (arg === '--jq') {
      jqFilter = args[++i]
      continue
    }
    if (arg === '-f' || arg === '-F') {
      const pair = args[++i]
      const eq = pair.indexOf('=')
      fields[pair.slice(0, eq)] = pair.slice(eq + 1)
      continue
    }
    positional.push(arg)
  }
  const endpoint = positional[0]
  if (method === 'GET' && endpoint.endsWith('/releases?per_page=100')) {
    process.stdout.write(JSON.stringify(state.releases))
    process.exit(0)
  }
  if (method === 'GET' && endpoint.includes('/git/matching-refs/tags/')) {
    const tag = endpoint.split('/git/matching-refs/tags/')[1]
    const out = state.tagCommit
      ? [{ ref: 'refs/tags/' + tag, object: { type: 'commit', sha: state.tagCommit } }]
      : []
    process.stdout.write(JSON.stringify(out))
    process.exit(0)
  }
  if (method === 'POST' && endpoint.endsWith('/git/refs')) {
    state.tagCommit = fields.sha
    save()
    process.stdout.write(JSON.stringify({ ref: fields.ref, object: { sha: fields.sha } }))
    process.exit(0)
  }
  const assetMatch = /\\/releases\\/assets\\/(\\d+)$/.exec(endpoint)
  if (assetMatch) {
    const assetId = Number(assetMatch[1])
    if (method === 'DELETE') {
      for (const rel of state.releases) {
        rel.assets = rel.assets.filter((a) => a.id !== assetId)
      }
      delete state.assetBytes[String(assetId)]
      save()
      process.exit(0)
    }
    process.stdout.write(Buffer.from(state.assetBytes[String(assetId)], 'base64'))
    process.exit(0)
  }
  const relMatch = /\\/releases\\/(\\d+)$/.exec(endpoint)
  if (relMatch) {
    const rel = state.releases.find((r) => r.id === Number(relMatch[1]))
    if (method === 'PATCH') {
      if (fields.draft === 'false') rel.draft = false
      if (fields.body !== undefined) rel.body = fields.body
      if (fields.target_commitish !== undefined) rel.target_commitish = fields.target_commitish
      save()
      if (jqFilter === '.html_url') {
        process.stdout.write(rel.html_url + '\\n')
      } else {
        process.stdout.write(JSON.stringify(rel))
      }
      process.exit(0)
    }
    process.stdout.write(JSON.stringify(rel))
    process.exit(0)
  }
}

console.error('Unhandled fake gh invocation:', JSON.stringify(args))
process.exit(2)
`
  const ghPath = join(bin, 'gh')
  writeFileSync(ghPath, fakeGh, 'utf8')
  chmodSync(ghPath, 0o755)

  const run = (mode, extraEnv = {}) =>
    execFileSync('bash', [SCRIPT, mode], {
      cwd: work,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'stablyai/orca-closed',
        TAG,
        VERSION,
        GITHUB_SHA: COMMIT,
        FAKE_GH_STATE: statePath,
        FAKE_GH_CALLS: callsPath,
        ...extraEnv
      }
    })

  return {
    work,
    run,
    readState: () => JSON.parse(readFileSync(statePath, 'utf8')),
    readCalls: () => JSON.parse(readFileSync(callsPath, 'utf8')),
    cleanup: () => rmSync(work, { recursive: true, force: true })
  }
}

describe.skipIf(process.platform === 'win32')('publish-closed-windows-release.sh', () => {
  it('fills an empty or whitespace-only existing draft from .github/release-notes and updates target_commitish', () => {
    const fixture = createFixture({
      notes: '## 주요 변경\n\n- 폐쇄망 봇 개선\n',
      initialRelease: {
        id: 7,
        tag_name: TAG,
        draft: true,
        target_commitish: '0000000000000000000000000000000000000000',
        body: '   \r\n\t  ',
        assets: [{ id: 1, name: 'react-docs-bundle.zip' }],
        html_url: `https://example.invalid/releases/${TAG}`
      }
    })
    try {
      fixture.run('check', { VERSION: '' })
      const url = fixture.run('publish').trim()
      expect(url).toBe(`https://example.invalid/releases/${TAG}`)

      const state = fixture.readState()
      const calls = fixture.readCalls()
      expect(calls.some((args) => args[0] === 'release' && args[1] === 'create')).toBe(false)

      const release = state.releases[0]
      expect(release.draft).toBe(false)
      expect(release.target_commitish).toBe(COMMIT)
      expect(release.assets.some((asset) => asset.name === 'react-docs-bundle.zip')).toBe(true)
      expect(release.body).toContain(`커밋 \`${COMMIT}\``)
      expect(release.body).toContain('## 주요 변경')
      expect(release.body).toContain('- 폐쇄망 봇 개선')
      expect(release.body).toContain('<!-- orca-components:start -->')
      expect(release.body).toContain('| Orca | 1.4.214 |')
      expect(release.body).toContain('<!-- orca-components:end -->')
    } finally {
      fixture.cleanup()
    }
  })

  it('blocks an empty draft when .github/release-notes still has [ ] placeholders', () => {
    const fixture = createFixture({
      notes: '## 주요 변경\n\n- [ ] 측정값 입력\n',
      initialRelease: {
        id: 8,
        tag_name: TAG,
        draft: true,
        target_commitish: COMMIT,
        body: '',
        assets: [],
        html_url: `https://example.invalid/releases/${TAG}`
      }
    })
    try {
      expect(() => fixture.run('check')).toThrow(/still have \[ \] to fill in/)
    } finally {
      fixture.cleanup()
    }
  })

  it('preserves a non-empty draft body, replaces a CRLF components block cleanly, and passes target_commitish', () => {
    const fixture = createFixture({
      notes: '## 저장소 기본 노트\n',
      initialRelease: {
        id: 9,
        tag_name: TAG,
        draft: true,
        target_commitish: '1111111111111111111111111111111111111111',
        body: '수동 작성 초안 본문\r\n\r\n<!-- orca-components:start -->\r\n이전 표\r\n<!-- orca-components:end -->\r\n',
        assets: [],
        html_url: `https://example.invalid/releases/${TAG}`
      }
    })
    try {
      fixture.run('publish')
      const release = fixture.readState().releases[0]
      expect(release.draft).toBe(false)
      expect(release.target_commitish).toBe(COMMIT)
      expect(release.body).toContain('수동 작성 초안 본문')
      expect(release.body).not.toContain('저장소 기본 노트')
      expect(release.body).not.toContain('이전 표')
      expect(release.body).not.toContain('수동 작성 초안 본문\r')
      expect(release.body).toContain(
        '수동 작성 초안 본문\n\n<!-- orca-components:start -->\n## 구성요소'
      )
    } finally {
      fixture.cleanup()
    }
  })

  it('blocks an existing draft whose body still contains [ ] placeholders', () => {
    const fixture = createFixture({
      notes: '## 저장소 노트는 채워짐\n',
      initialRelease: {
        id: 10,
        tag_name: TAG,
        draft: true,
        target_commitish: COMMIT,
        body: '초안 본문\n- [ ] 확인 필요\n',
        assets: [],
        html_url: `https://example.invalid/releases/${TAG}`
      }
    })
    try {
      expect(() => fixture.run('check')).toThrow(/still have \[ \] to fill in/)
      expect(() => fixture.run('publish')).toThrow(/still have \[ \] to fill in/)
      expect(fixture.readState().releases[0].draft).toBe(true)
    } finally {
      fixture.cleanup()
    }
  })
})
