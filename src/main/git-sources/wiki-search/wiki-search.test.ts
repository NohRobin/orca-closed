// Real settings, index files and searches in a throwaway home, against a model server on localhost.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import type { WikiModelInput } from '../../../shared/git-sources/wiki-search-model'
import { wikiShownText } from '../../../shared/git-sources/wiki-shown-text'
import { setSecretStore } from '../../../shared/secure-storage/secret-store'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import { LazyRuntimeSkillCommands } from '../../runtime/integrations/skill/lazy-runtime-skill-commands'
import { createGitSnapshot, writeGitSources, type StoredGitSource } from '../git-source-store'
import { removeGitSource } from '../git-sources-service'
import { readGitWikiPage, searchGitWikis } from '../git-wiki-reader'
import { holdFileOnWindows } from '../windows-file-holder.test-fixture'
import { embedWikiTexts } from './wiki-embedding-client'
import { scheduleWikiIndexing } from './wiki-indexer'
import {
  checkWikiModel,
  clearWikiSearch,
  saveWikiSearch,
  wikiSearchStatus
} from './wiki-search-settings'
import { wikiSections } from './wiki-sections'
import { WikiVectorFile } from './wiki-vector-file'

const base = mkdtempSync(join(tmpdir(), 'orca-wiki-search-'))
const userData = join(base, 'user-data')
const indexFolder = join(userData, 'git-sources', 'wiki-index')
const ID = '0123456789abcdef'

// Stands in for meaning: each topic is a direction, whatever words a text uses for it.
const TOPICS = [/배포|릴리스|출시/, /연차|휴가|쉬는/, /VPN|원격 접속|재택/]
type Embedded = { input: string[]; authorization: string | undefined }
let requests: Embedded[] = []
let answer: { status: number; location?: string } | 'none' | null = null
let sizeOf = (): number => 4
let maxChars = Infinity
let server: Server
let url = ''

const environment = {
  getPath: () => userData,
  getAppPath: () => userData,
  getVersion: () => '0.0.0',
  isPackaged: () => false,
  onWillQuit: () => {},
  exit: () => {},
  getAppMetrics: () => []
}
const flipped = (bytes: Buffer): Buffer => Buffer.from(bytes.map((byte) => byte ^ 0xff))
const secretStore = {
  isEncryptionAvailable: () => true,
  describeProtectionGap: () => null,
  encryptString: (text: string) => flipped(Buffer.from(text, 'utf8')),
  decryptString: (sealed: Buffer) => flipped(sealed).toString('utf8')
}

const listen = (made: Server): Promise<string> =>
  new Promise((resolve) =>
    made.listen(0, '127.0.0.1', () => {
      const address = made.address()
      resolve(`http://127.0.0.1:${typeof address === 'object' ? address?.port : 0}`)
    })
  )

const model = (changed: Partial<WikiModelInput> = {}): WikiModelInput => ({
  baseUrl: url,
  preset: 'custom',
  model: 'test-model',
  queryPrefix: 'q: ',
  documentPrefix: 'd: ',
  apiKey: 'sk-test-key',
  ...changed
})

async function stored(id: string, name: string, pages: Record<string, string>) {
  const snapshot = await createGitSnapshot((folder) =>
    writeFile(
      join(folder, 'wiki.json'),
      JSON.stringify({
        pages: Object.entries(pages).map(([title, text]) => ({ path: `${title}.md`, title, text }))
      })
    )
  )
  const source: StoredGitSource = {
    id,
    name,
    url: `http://${id}.internal/${name}`,
    ref: '',
    parts: { skills: false, mcp: false, wiki: true },
    repository: {},
    wiki: { snapshot }
  }
  return source
}

async function register(pages: Record<string, string>): Promise<void> {
  await writeGitSources([await stored(ID, 'team/agents', pages)])
  scheduleWikiIndexing()
}

const settled = (state: 'ready' | 'waiting' = 'ready'): Promise<void> =>
  vi.waitFor(async () => expect((await wikiSearchStatus()).index?.state).toBe(state), 5_000)

const documents = (): string[] =>
  requests.flatMap(({ input }) => input).filter((text) => text.startsWith('d: '))

const DEPLOY =
  '# 개요\n서비스 안내\n\n## 일정\n릴리스는 매주 화요일 오후 3시다.\n승인자는 팀장이다.\n'
const PAGES = { '운영 안내': DEPLOY, '휴가 규정': '# 신청\n연차는 3일 전에 신청한다.\n' }

beforeAll(async () => {
  setAppEnvironment(environment)
  initOrcaProfilePaths()
  setSecretStore(secretStore)
  vi.stubEnv('HOME', base)
  vi.stubEnv('USERPROFILE', base)
  server = createServer((request, response) => {
    let text = ''
    request.on('data', (chunk) => (text += chunk))
    request.on('end', () => {
      const { input }: { input: string[] } = JSON.parse(text)
      requests.push({ input, authorization: request.headers.authorization })
      if (answer === 'none') {
        return
      }
      const tooLong = input.some((one) => one.length > maxChars)
      const status = answer?.status ?? (tooLong ? 400 : 200)
      response.writeHead(status, answer?.location ? { location: answer.location } : {})
      const data = input.map((one, index) => ({
        index,
        embedding: Array.from({ length: sizeOf() }, (_, at) => (TOPICS[at]?.test(one) ? 1 : 0.1))
      }))
      response.end(JSON.stringify({ data: data.toReversed() }))
    })
  })
  url = await listen(server)
})

beforeEach(() => {
  requests = []
  answer = null
  sizeOf = () => 4
  maxChars = Infinity
})

afterEach(async () => {
  await writeGitSources([])
  await clearWikiSearch()
  await vi.waitFor(async () => {
    expect((await wikiSearchStatus()).index).toBeUndefined()
    expect(existsSync(indexFolder) ? readdirSync(indexFolder) : []).toEqual([])
  })
})

afterAll(() => {
  server.close()
  vi.unstubAllEnvs()
  rmSync(base, { recursive: true, force: true })
})

it('cuts pages at headings outside code, and long sections without losing a character', () => {
  const text = [
    'intro',
    '# One {/*one*/}',
    '````md',
    '```',
    '# not a heading',
    '````',
    '## Two ##',
    `${'긴 문장입니다. '.repeat(2_000)}😀`,
    '### Three'
  ].join('\n')
  const sections = wikiSections(text)
  expect(sections.map(({ start, end }) => text.slice(start, end)).join('')).toBe(text)
  expect([...new Set(sections.map(({ heading }) => heading))]).toEqual(['', 'One', 'Two', 'Three'])
  expect(sections.filter(({ heading }) => heading === 'Two').length).toBeGreaterThan(2)
  expect(Math.max(...sections.map(({ start, end }) => end - start))).toBeLessThanOrEqual(6_000)
  expect(wikiSections('😀'.repeat(5_000)).every(({ end }) => end % 2 === 0)).toBe(true)
})

it('cuts a page at a heading that holds a million blanks', () => {
  const blanks = ' '.repeat(1_000_000)
  const text = `첫 줄\n## 제목${blanks}끝 {/* 메모 */} ##\n본문`
  expect([...new Set(wikiSections(text).map(({ heading }) => heading))]).toEqual([
    '',
    `제목${blanks}끝`
  ])
  expect(wikiShownText(`# 표시${blanks}끝 {#id} ##`)).toBe(`# 표시${blanks}끝${' '.repeat(9)}`)
})

it('finds a page by meaning and hands over its whole matching section', async () => {
  await register(PAGES)
  await saveWikiSearch(model())
  await settled()
  const { method, hits } = await searchGitWikis('새 버전 출시는 언제?')
  expect(method).toBe('semantic')
  expect(hits[0]).toMatchObject({
    ref: 'team/agents:운영 안내.md',
    sections: [{ heading: '일정', text: DEPLOY.slice(DEPLOY.indexOf('## 일정')) }, {}]
  })
  expect(requests.at(-1)).toEqual({
    input: ['q: 새 버전 출시는 언제?'],
    authorization: 'Bearer sk-test-key'
  })
  expect(documents()).toContain(`d: 휴가 규정\n${PAGES['휴가 규정']}`)
  const [file] = readdirSync(indexFolder)
  expect(readFileSync(join(indexFolder, file!)).includes('화요일')).toBe(false)
})

it('embeds only sections that changed, and all of them again for another model', async () => {
  await register(PAGES)
  await saveWikiSearch(model())
  await settled()
  expect(documents()).toHaveLength(3)

  requests = []
  await register({ ...PAGES, '운영 안내': DEPLOY.replace('화요일', '수요일') })
  await settled()
  expect(documents()).toEqual([expect.stringContaining('수요일')])

  requests = []
  await saveWikiSearch(model({ documentPrefix: 'd: new ' }))
  await settled()
  expect(documents()).toHaveLength(3)

  requests = []
  sizeOf = () => 5
  expect(await searchGitWikis('출시')).toMatchObject({ method: 'keyword' })
  await settled()
  expect(documents()).toHaveLength(3)
  expect(await searchGitWikis('출시')).toMatchObject({ method: 'semantic' })
})

it('keeps every whole vector of an index file that was cut off in the middle of a write', async () => {
  const path = join(base, 'cut', 'one.vec')
  const entry = (digit: string, at: number) => ({
    hash: digit.repeat(64),
    vector: Float32Array.from([0, 1, 2], (axis) => (axis === at ? 1 : 0))
  })
  const file = await WikiVectorFile.open(path, 'model')
  await file.append([entry('a', 0), entry('b', 1)])
  await file.append([entry('c', 2)])
  truncateSync(path, readFileSync(path).length - 7)

  const reopened = await WikiVectorFile.open(path, 'model')
  expect(['a', 'b', 'c'].map((digit) => reopened.get(digit.repeat(64))?.join())).toEqual([
    '1,0,0',
    '0,1,0',
    undefined
  ])
  await reopened.append([entry('d', 2)])
  const again = await WikiVectorFile.open(path, 'model')
  expect(again.get('d'.repeat(64))?.join()).toBe('0,0,1')
  expect((await WikiVectorFile.open(path, 'other')).get('a'.repeat(64))).toBeUndefined()
})

it('keeps an index file whole, and one model apart from another, after a failed write', async () => {
  const path = join(base, 'failed', 'one.vec')
  const entry = (digit: string, at: number) => ({
    hash: digit.repeat(64),
    vector: Float32Array.from([0, 1, 2], (axis) => (axis === at ? 1 : 0))
  })
  const kept = async (name: string) => {
    const file = await WikiVectorFile.open(path, name)
    return ['a', 'b', 'c', 'd'].filter((digit) => file.get(digit.repeat(64)))
  }
  // A folder in the way of the temporary file, or of the file itself, fails a write for real.
  const failing = async (blocked: string, work: () => Promise<unknown>) => {
    const aside = `${blocked}.aside`
    const existed = existsSync(blocked)
    if (existed) {
      renameSync(blocked, aside)
    }
    mkdirSync(blocked, { recursive: true })
    await expect(work()).rejects.toThrow()
    rmSync(blocked, { recursive: true })
    if (existed) {
      renameSync(aside, blocked)
    }
  }

  const old = await WikiVectorFile.open(path, 'old')
  await failing(`${path}.tmp`, () => old.append([entry('a', 0)]))
  await old.append([entry('b', 1)])
  expect(await kept('old')).toEqual(['b'])

  const next = await WikiVectorFile.open(path, 'new')
  await failing(`${path}.tmp`, () => next.append([entry('c', 2)]))
  await next.append([entry('d', 2)])
  expect(await kept('new')).toEqual(['d'])
  expect(await kept('old')).toEqual([])

  await failing(path, () => next.append([entry('a', 0)]))
  // As if the disk had filled up in the middle of that record.
  appendFileSync(path, 'half a record')
  await next.append([entry('c', 1)])
  expect(await kept('new')).toEqual(['c', 'd'])
})

it('searches by keywords, and says why, whenever meaning is not available', async () => {
  await register(PAGES)
  const byKeyword = { method: 'keyword', hits: [{ ref: 'team/agents:휴가 규정.md' }] }
  expect(await searchGitWikis('연차')).toMatchObject({ ...byKeyword, reason: { code: 'not-set' } })

  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  answer = { status: 503 }
  await saveWikiSearch(model())
  await settled('waiting')
  expect(await searchGitWikis('연차')).toMatchObject({
    ...byKeyword,
    reason: { code: 'server', detail: '503' }
  })
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/연차|sk-test-key|127\.0\.0\.1/)
  log.mockRestore()

  answer = null
  scheduleWikiIndexing()
  await settled()
  expect(await searchGitWikis('연차')).toMatchObject({ method: 'semantic' })
  answer = { status: 401 }
  expect(await searchGitWikis('연차')).toMatchObject({ ...byKeyword, reason: { code: 'auth' } })
})

it('sends nothing to an outside address, a redirect target or a proxy', async () => {
  const outside: string[] = []
  const other = createServer((request, response) => {
    outside.push(request.url ?? '')
    response.end('{}')
  })
  const otherUrl = await listen(other)
  vi.stubEnv('HTTP_PROXY', otherUrl)
  vi.stubEnv('http_proxy', otherUrl)
  try {
    for (const [baseUrl, code] of [
      ['http://8.8.8.8:4000', 'external-address'],
      ['https://api.openai.com', 'external-address'],
      ['http://[::ffff:8.8.8.8]:4000', 'external-address'],
      ['http://[2001:db8::1]:4000', 'external-address'],
      ['http://user:pass@127.0.0.1:1', 'url-credentials'],
      ['file:///etc/hosts', 'url-invalid']
    ]) {
      expect(await saveWikiSearch(model({ baseUrl }))).toMatchObject({ ok: false, code })
      expect(await checkWikiModel(model({ baseUrl }))).toMatchObject({ ok: false, code })
    }
    expect(await wikiSearchStatus()).toEqual({ settings: null })
    answer = { status: 307, location: `${otherUrl}/v1/embeddings` }
    expect(await checkWikiModel(model())).toMatchObject({ ok: false, code: 'redirect' })
    answer = null
    // The name now leads outside, though it was fine when it was saved.
    const moved = embedWikiTexts(model({ baseUrl: 'http://models.example.com' }), 'query', ['x'], {
      timeoutMs: 1_000,
      resolveHost: async () => ['10.0.0.1', '93.184.216.34']
    })
    await expect(moved).rejects.toMatchObject({ code: 'external-address' })
    // It connects to the address that was checked instead of asking for the name again.
    const pinned = embedWikiTexts(
      model({ baseUrl: url.replace('127.0.0.1', 'models.example.com') }),
      'query',
      ['x'],
      { timeoutMs: 1_000, resolveHost: async () => ['127.0.0.1'] }
    )
    expect(await pinned).toHaveLength(1)
    expect(outside).toEqual([])
  } finally {
    vi.stubEnv('HTTP_PROXY', undefined)
    vi.stubEnv('http_proxy', undefined)
    other.close()
  }
})

it('keeps a saved key only for the address it was saved for', async () => {
  await saveWikiSearch(model())
  await checkWikiModel(model({ apiKey: '', baseUrl: `${url}/v1` }))
  await checkWikiModel(model({ apiKey: '', baseUrl: url.replace('127.0.0.1', 'localhost') }))
  await checkWikiModel(model({ apiKey: '', baseUrl: `${url}/other` }))
  const sent = requests.map(({ authorization }) => authorization)
  expect(sent[0]).toBe('Bearer sk-test-key')
  expect(sent.slice(1).filter(Boolean)).toEqual([])
})

it('forgets a saved key when asked to, without another key in its place', async () => {
  await saveWikiSearch(model())
  await saveWikiSearch(model({ apiKey: '' }))
  expect((await wikiSearchStatus()).settings?.hasApiKey).toBe(true)
  await saveWikiSearch(model({ apiKey: '', forgetKey: true }))
  expect((await wikiSearchStatus()).settings?.hasApiKey).toBe(false)
})

it('asks for a refused long section in parts, so the server cuts nothing off', async () => {
  maxChars = 1_200
  const long = `# 긴 절\n${Array.from({ length: 300 }, (_, line) => `${line}번째 줄 내용`).join('\n')}\n끝에 있는 VPN 안내`
  await register({ 긴문서: long })
  await saveWikiSearch(model())
  await settled()
  const accepted = documents().filter((text) => text.length <= maxChars && text !== 'd: .')
  expect(accepted.map((text) => text.replace('d: 긴문서\n', '')).join('')).toContain(
    '끝에 있는 VPN'
  )
  expect(accepted.map((text) => text.replace('d: 긴문서\n', '')).join('')).toBe(long)
})

it('cuts sections down to a 512-token model, but not for a server that refuses everything', async () => {
  maxChars = 500
  await register({ 짧은문서: `# 절\n${'가나다 '.repeat(160)}` })
  await saveWikiSearch(model())
  await settled()

  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  requests = []
  answer = { status: 400 }
  await saveWikiSearch(model({ model: 'mistyped' }))
  await settled('waiting')
  expect(requests).toHaveLength(2)
  log.mockRestore()
})

// A silent server is waited for in real time before keywords take over.
it('waits for a silent server once, then searches by keywords until it answers again', async () => {
  await register(PAGES)
  await saveWikiSearch(model())
  await settled()
  answer = 'none'
  const reason = { method: 'keyword', reason: { code: 'timeout' } }
  expect(await searchGitWikis('연차')).toMatchObject(reason)
  requests = []
  const asked = performance.now()
  for (const words of ['휴가', '쉬는 날', '연차 신청']) {
    expect(await searchGitWikis(words)).toMatchObject(reason)
  }
  expect(performance.now() - asked).toBeLessThan(1_000)
  expect(requests).toEqual([])

  answer = null
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
  expect(await searchGitWikis('연차')).toMatchObject(reason)
  await vi.waitFor(async () =>
    expect(await searchGitWikis('연차')).toMatchObject({ method: 'semantic' })
  )
  clock.mockRestore()
}, 15_000)

it('indexes what another process registered after indexing had finished', async () => {
  await register(PAGES)
  await saveWikiSearch(model())
  await settled()
  await writeGitSources([await stored(ID, 'team/agents', { ...PAGES, 원격: '# VPN\n재택 접속' })])
  expect(await searchGitWikis('VPN')).toMatchObject({
    method: 'keyword',
    reason: { code: 'indexing' }
  })
  await vi.waitFor(async () =>
    expect(await searchGitWikis('VPN')).toMatchObject({ method: 'semantic' })
  )
})

it('keeps two repositories of one name apart, in hits and in reading them', async () => {
  const other = 'fedcba9876543210'
  await writeGitSources([
    await stored(ID, 'team/docs', { Home: '# A\n배포는 화요일' }),
    await stored(other, 'team/docs', { Home: '# B\n배포는 금요일' })
  ])
  await saveWikiSearch(model())
  await settled()
  for (const words of ['출시', '배포는']) {
    const { hits } = await searchGitWikis(words)
    expect(hits).toHaveLength(2)
    const texts = await Promise.all(
      hits.map(async ({ ref }) => (await readGitWikiPage(ref, 0)).text)
    )
    expect(texts.toSorted()).toEqual(['# A\n배포는 화요일', '# B\n배포는 금요일'])
  }
  await clearWikiSearch()
  expect((await searchGitWikis('배포는')).hits).toHaveLength(2)
})

it('reads a page by a number no shell runs, the same after a refresh and for no other page', async () => {
  const names = [
    '$(touch x)',
    '`id`',
    '%PATH% & "y"',
    "'; rm z #",
    '배포',
    '배포 '.normalize('NFD')
  ]
  const pages = Object.fromEntries(names.map((name) => [name, `공통 ${name}`]))
  const other = 'fedcba9876543210'
  const register = async (more: Record<string, string> = {}) =>
    writeGitSources([
      await stored(ID, 'team/docs', { ...more, ...pages }),
      await stored(other, 'team/docs', { 배포: '다른 저장소' })
    ])
  await register()
  const idOf = async (name: string, repository = ID): Promise<string> => {
    const { docId } = await readGitWikiPage(`team/docs@${repository.slice(0, 8)}:${name}.md`, 0)
    return docId!
  }
  const ids = await Promise.all(names.map((name) => idOf(name)))
  expect(ids[0]).toBe('doc-728df11a64afd852')
  expect(new Set([...ids, await idOf('배포', other)]).size).toBe(names.length + 1)
  const { hits } = await searchGitWikis('공통')
  expect(hits.length).toBeGreaterThan(0)
  expect(hits.every(({ docId }) => ids.includes(docId!))).toBe(true)
  await register({ 앞에: '새 문서', [ids[0]!]: '번호를 제목으로 쓴 문서' })
  for (const [at, name] of names.entries()) {
    expect(ids[at]).toMatch(/^doc-[0-9a-f]{16}$/)
    expect((await readGitWikiPage(ids[at]!, 0)).text).toBe(`공통 ${name}`)
  }
  await writeGitSources([await stored(ID, 'team/docs', { [ids[0]!]: '없어진 번호를 딴 문서' })])
  await expect(readGitWikiPage(ids[0]!, 0)).rejects.toThrow('No wiki page is named')
})

it('never leaves out the closest section of a page while showing a lesser one of it', async () => {
  const filler = '설명 문장입니다. '
  const part = (heading: string, topic: string, chars: number) =>
    `# ${heading}\n${topic} ${filler.repeat(Math.ceil(chars / filler.length))}\n`
  await register({
    첫째: part('하나', '배포', 5_000) + part('둘', '릴리스', 5_000),
    둘째: `${part('답', '출시', 5_000)}# 참고\n링크\n`
  })
  await saveWikiSearch(model())
  await settled()
  const { hits } = await searchGitWikis('배포')
  expect(hits.map(({ sections }) => sections?.[0]?.heading).toSorted()).toEqual(['답', '하나'])
})

const removeSource = (id: string): Promise<void> => {
  const skills = new LazyRuntimeSkillCommands({
    getRuntimeId: () => 'test-runtime',
    getUserDataPath: () => userData,
    isPackaged: () => false,
    getSettings: () => ({}),
    listRepos: () => [],
    listFolderWorkspaces: () => [],
    listResolvedWorktrees: async () => [],
    showManagedWorktree: async () => {
      throw new Error('unused')
    },
    skillTransactionRecovery: Promise.resolve()
  })
  return removeGitSource({ skills, agentMcpServerNames: async () => new Set() }, id)
}

it("deletes a removed repository's index", async () => {
  await register(PAGES)
  await saveWikiSearch(model())
  await settled()
  expect(readdirSync(indexFolder)).toEqual([`${ID}.vec`])
  await removeSource(ID)
  await vi.waitFor(() => expect(readdirSync(indexFolder)).toEqual([]))
})

it('keeps wiki search model in memory only when OS encryption is unavailable without writing plaintext to disk', async () => {
  const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const keyFile = join(base, '.orca', 'wiki-search-model.enc')
  setSecretStore({
    ...secretStore,
    isEncryptionAvailable: () => false
  })
  try {
    await register(PAGES)
    expect(await saveWikiSearch(model())).toBeNull()
    expect(existsSync(keyFile)).toBe(false)
    expect(await wikiSearchStatus()).toMatchObject({
      settings: { baseUrl: url, model: 'test-model', hasApiKey: true },
      sessionOnly: true
    })
    await settled()
    expect(await searchGitWikis('새 버전 출시는 언제?')).toMatchObject({ method: 'semantic' })
  } finally {
    setSecretStore(secretStore)
    warnSpy.mockRestore()
  }
})

// Windows refuses to replace, write or delete what a scanner or a backup holds open.
describe.runIf(process.platform === 'win32')('an index file another program holds', () => {
  const entry = (digit: string) => ({
    hash: digit.repeat(64),
    vector: Float32Array.from([1, 0, 0])
  })
  const kept = async (path: string) => {
    const file = await WikiVectorFile.open(path, 'model')
    return ['a', 'b', 'c'].filter((digit) => file.get(digit.repeat(64)))
  }

  // PowerShell takes seconds to start on a busy runner.
  it('is replaced once it is let go, and stays whole when it is not', async () => {
    const path = join(base, 'held', 'one.vec')
    const file = await WikiVectorFile.open(path, 'model')
    await file.append([entry('a'), entry('b')])

    const brief = await holdFileOnWindows(path)
    writeFileSync(`${path}.other`, '')
    expect(() => renameSync(`${path}.other`, path)).toThrow(/EPERM|EACCES|EBUSY/)
    const released = brief.letGo(300)
    await file.keepOnly(new Set([entry('a').hash]))
    await released
    expect(await kept(path)).toEqual(['a'])

    const long = await holdFileOnWindows(path)
    await expect(file.append([entry('b')])).rejects.toThrow(/EPERM|EACCES|EBUSY/)
    await expect(file.append([entry('b')])).rejects.toThrow(/EPERM|EACCES|EBUSY/)
    await long.letGo(0)
    expect(existsSync(`${path}.tmp`)).toBe(false)
    expect(await kept(path)).toEqual(['a'])
    await file.append([entry('c')])
    expect(await kept(path)).toEqual(['a', 'c'])
  }, 60_000)

  // PowerShell takes seconds to start on a busy runner.
  it('is deleted once it is let go', async () => {
    await register(PAGES)
    await saveWikiSearch(model())
    await settled()
    const path = join(indexFolder, `${ID}.vec`)
    const holder = await holdFileOnWindows(path)
    expect(() => unlinkSync(path)).toThrow(/EPERM|EACCES|EBUSY/)
    await removeSource(ID)
    const released = holder.letGo(1_000)
    await vi.waitFor(() => expect(readdirSync(indexFolder)).toEqual([]), 10_000)
    await released
  }, 60_000)
})

it('keeps the vectors of pages with front matter, which only the search by keywords reads', async () => {
  await register({
    안내: '---\ntitle: 출장\nsummary: 정산 방법\ntags: [여비]\n---\n# 안내\n14일 안에 낸다.\n'
  })
  await saveWikiSearch(model())
  await settled()
  // As closed.10 embedded it: a changed input would make every PC index its wikis again.
  expect(documents()).toEqual([`d: 안내\n# 안내\n14일 안에 낸다.\n`])
  const about = { title: '안내', heading: '안내', summary: '정산 방법', tags: ['여비'] }
  expect(await searchGitWikis('여비')).toMatchObject({ method: 'semantic', hits: [about] })
  await clearWikiSearch()
  expect(await searchGitWikis('여비')).toMatchObject({ method: 'keyword', hits: [about] })
})

it('names the headings after a cut, and where each can be read', async () => {
  const filler = `${'가'.repeat(99)}\n`
  const parts = Array.from({ length: 20 }, (_, at) => `### 세부 ${at}\n${filler}`).join('')
  const text = `# 처음\n${filler.repeat(60)}## 하나\n\`\`\`\n# 코드\n\`\`\`\n${parts}## 둘\n${filler}`
  await register({ 긴글: text })
  const { nextOffset, rest } = await readGitWikiPage('긴글', 0)
  expect([nextOffset, rest!.cut, rest!.total]).toEqual([6000, '처음', 22])
  expect(rest!.headings.map(({ heading }) => heading)).toEqual([
    '하나',
    ...Array.from({ length: 10 }, (_, at) => `세부 ${at}`),
    '둘'
  ])
  for (const { heading, level, offset } of rest!.headings) {
    const { text: from } = await readGitWikiPage('긴글', offset)
    expect(from.startsWith(`${'#'.repeat(level)} ${heading}\n`)).toBe(true)
  }
  expect((await readGitWikiPage('긴글', 6000)).rest).toBeUndefined()
})

// A pattern that tries again from every blank takes many minutes for this many.
it('names a heading after a cut that holds a very long run of blanks', async () => {
  const blanks = ' '.repeat(1_000_000)
  await register({
    긴글: `${'가'.repeat(6_000)}\n## 절${blanks}끝 {/*id*/} ##\n## 다음${blanks}##`
  })
  const { rest } = await readGitWikiPage('긴글', 0)
  expect(rest!.headings.map(({ heading }) => heading)).toEqual(['절', '다음'])
})

it('reads a page by the name a search shows, unless two pages share it', async () => {
  await register({ a: '# 안내\n주차', b: '# 안내\n식당', c: '# 기준\n배포', 기준: '# 회의실' })
  expect((await readGitWikiPage('회의실', 0)).ref).toBe('team/agents:기준.md')
  expect((await readGitWikiPage('기준', 0)).ref).toBe('team/agents:기준.md')
  const [a, b] = [await readGitWikiPage('a', 0), await readGitWikiPage('b', 0)]
  await expect(readGitWikiPage('안내', 0)).rejects.toThrow(
    `by its ref: ${a.docId} (team/agents:a.md), ${b.docId} (team/agents:b.md)`
  )
})

it('answers a ref whose separators were retyped with the exact one', async () => {
  await register({ '2024/04/25/올림': '# 올림', '2024/04/26/올림': '# 다음 날' })
  const retyped = readGitWikiPage('team/agents:2024-04-25/올림.md', 0)
  const error = await retyped.then(() => '', String)
  const [, docId = ''] =
    /exact ref: (doc-\w+) \(team\/agents:2024\/04\/25\/올림\.md\)$/.exec(error) ?? []
  expect((await readGitWikiPage(docId, 0)).text).toBe('# 올림')
  await expect(readGitWikiPage('2024-04-27/올림', 0)).rejects.toThrow('Search for it first.')
})
