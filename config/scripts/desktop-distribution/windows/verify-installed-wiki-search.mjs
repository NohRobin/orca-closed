// Runs an installed Orca through the team wiki's search by meaning, with a stand-in model server, Git
// server and OpenCode on this computer. One phase per installed version, on the same user data:
//   seed      the release before: registers a wiki, sets up search by meaning and uses it
//   check     the new build: the same settings and index, proxies, HTTPS, outage, restart, removal
//   rollback  the release before again: still reads, searches and refreshes what is registered
// Usage: node verify-installed-wiki-search.mjs <phase> <work folder> <user data> <orca cli> <app> [app arguments...]
// ORCA_CHECK_TLS_HOST names a host that leads to this computer and whose certificate, tls-cert.pem in
// the work folder, the operating system trusts; `certificate` as the phase writes that file.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { spawnProcess } from '@orca/process-host'
import { createSelfSignedCertForHost } from '../../../../src/main/network/node-env-proxy-fetch.test-fixture.ts'
import {
  expect,
  installedOrca,
  listen,
  pass,
  run,
  runPhase,
  startModelServer,
  until,
  windows
} from './installed-orca-session.mjs'

const [phase, ...where] = process.argv.slice(2)
const orca = installedOrca(where)
const { bin, cli, env, folder, rpc, search, userData } = orca
const records = join(folder, 'records')
const project = join(folder, 'sample project')
const indexFolder = join(userData, 'git-sources', 'wiki-index')
const keyFile = join(homedir(), '.orca', 'wiki-search-model.enc')
const tlsHost = process.env.ORCA_CHECK_TLS_HOST
const KEY = 'sk-installed-check-key'
const QUESTION = '새 버전 출시는 언제 하나요?'
const DEPLOY = '# 개요\n서비스 안내\n\n## 일정\n릴리스는 매주 화요일 오후 3시다.\n'
const LEAVE = '# 신청\n연차는 3일 전에 신청한다.\n'
// Orca now hides the marks in this one, so its parts are the only ones the model reads again.
const TOOLS = '# 도구 {#tools}\n<!-- 숨김 -->\n계산기 안내\n'

for (const path of [records, project]) {
  mkdirSync(path, { recursive: true })
}

if (phase === 'certificate') {
  const { key, cert } = createSelfSignedCertForHost(tlsHost)
  writeFileSync(join(folder, 'tls-key.pem'), key)
  writeFileSync(join(folder, 'tls-cert.pem'), cert)
  process.exit(0)
}

// The path is written in: a terminal host kept from an earlier launch has that launch's environment.
const WINDOWS_AGENT = `
using System; using System.IO; using System.Threading;
public static class Agent {
  public static int Main(string[] args) {
    if (Array.IndexOf(args, "--version") >= 0) { Console.WriteLine("1.18.2"); return 0; }
    var file = Path.Combine(${JSON.stringify(records)}, Guid.NewGuid().ToString() + ".json");
    File.WriteAllText(file + ".tmp", Environment.GetEnvironmentVariable("OPENCODE_CONFIG_CONTENT") ?? "{}"); File.Move(file + ".tmp", file);
    Thread.Sleep(Timeout.Infinite); return 0;
  }
}`
const POSIX_AGENT = `#!/usr/bin/env node
const fs = require('node:fs')
if (process.argv.includes('--version')) { console.log('1.18.2'); process.exit(0) }
const file = ${JSON.stringify(records)} + '/' + process.pid + '.json'
fs.writeFileSync(file + '.tmp', process.env.OPENCODE_CONFIG_CONTENT || '{}')
fs.renameSync(file + '.tmp', file); setInterval(() => {}, 60000)
`

const sources = async () => (await rpc('gitSources.list')).sources

async function openCodeConfig() {
  const seen = new Set(readdirSync(records))
  const launched = await run(
    cli,
    ['agent', 'launch', '--agent', 'opencode', '--surface', 'terminal', '--json'].concat([
      '--worktree',
      `path:${project}`
    ]),
    { env }
  )
  const handle = /"handle":\s*"([^"]+)"/.exec(launched)?.[1]
  const record = await until('OpenCode to start', 60, () =>
    readdirSync(records).find((name) => name.endsWith('.json') && !seen.has(name))
  ).catch(async (error) => {
    const shown = await run(cli, ['terminal', 'read', '--terminal', handle], { env })
    throw new Error(`${error.message}: ${launched}${shown}`)
  })
  if (handle) {
    await run(cli, ['terminal', 'close', '--terminal', handle, '--json'], { env })
  }
  return JSON.parse(readFileSync(join(records, record), 'utf8'))
}

const model = (baseUrl, changed = {}) => ({
  baseUrl,
  preset: 'custom',
  model: 'check-model',
  queryPrefix: 'q: ',
  documentPrefix: 'd: ',
  apiKey: KEY,
  ...changed
})
const indexed = () =>
  until('the wiki to be indexed', 60, async () => {
    const { index } = await rpc('gitSources.wiki.model.status')
    return index?.state === 'ready' && index
  })

/** Sends everything that honors a proxy setting to `port`, as a managed company computer would. */
async function systemProxy(port) {
  if (!windows) {
    return
  }
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
  const set = (name, type, data) =>
    run('reg.exe', ['add', key, '/v', name, '/t', type, '/d', data, '/f'])
  if (port) {
    await set('ProxyServer', 'REG_SZ', `127.0.0.1:${port}`)
  }
  await set('ProxyEnable', 'REG_DWORD', port ? '1' : '0')
}

async function seed(gitServer) {
  const config = join(homedir(), '.config', 'opencode', 'opencode.json')
  mkdirSync(dirname(config), { recursive: true })
  writeFileSync(
    config,
    JSON.stringify({ provider: { local: { options: { baseURL: 'http://localhost:1/v1' } } } })
  )
  if (windows) {
    const source = join(folder, 'opencode.cs')
    writeFileSync(source, WINDOWS_AGENT)
    await run('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Add-Type -Path '${source}' -OutputType ConsoleApplication -OutputAssembly '${join(bin, 'opencode.exe')}'`
    ])
  } else {
    writeFileSync(join(bin, 'opencode'), POSIX_AGENT, { mode: 0o755 })
  }
  await orca.publish('agents', { 'README.md': 'sample' })
  await orca.publish('agents.wiki', {
    '운영-안내.md': DEPLOY,
    '휴가-규정.md': LEAVE,
    '도구-안내.md': TOOLS
  })
  await orca.publish('second.wiki', { 'Home.md': '# VPN\n원격 접속 안내\n' })

  await orca.start()
  await run(cli, ['repo', 'add', '--path', project, '--kind', 'folder', '--json'], { env })
  await rpc('mcpServers.add', {
    source: JSON.stringify({ mcpServers: { notes: { command: 'node', args: ['-e', '0'] } } })
  })
  const { source } = await rpc('gitSources.add', {
    url: `${gitServer.url}/team/agents.git`,
    parts: { skills: false, mcp: false, wiki: true }
  })
  expect('The wiki was not downloaded', !source.wiki?.error, source)
  const found = await search('화요일')
  expect('The page was not found', found.includes('운영-안내.md'), found)
  const { mcp } = await openCodeConfig()
  expect('OpenCode in the release before did not get the MCP server', mcp?.notes, mcp)
  const server = await startModelServer()
  await rpc('gitSources.wiki.model.save', model(`http://127.0.0.1:${server.port}`))
  await indexed()
  const byMeaning = await search(QUESTION)
  expect('Search by meaning before', byMeaning.includes('검색 방식: 뜻 검색'), byMeaning)
  orca.keep({ id: source.id, port: new URL(gitServer.url).port, modelPort: server.port })
  await server.close()
  pass('the release before registered a wiki and found its page by keywords and by meaning')
}

/** Another program that has the key file open and lets nobody delete it, until `release`. */
async function holdKeyFile() {
  const holder = spawnProcess({
    program: 'powershell.exe',
    args: [
      '-NoProfile',
      '-Command',
      "$ErrorActionPreference = 'Stop'; $f = [IO.File]::Open($env:ORCA_CHECK_HELD_FILE, 'Open', 'Read', 'Read'); [Console]::Out.WriteLine('orca-check-held'); Start-Sleep 300; $f.Close()"
    ],
    env: { ...env, ORCA_CHECK_HELD_FILE: keyFile },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let ended = null
  let said = ''
  let complained = ''
  const end = new Promise((done) => {
    holder.once('error', (error) => done((ended ??= String(error))))
    holder.once('exit', (code, signal) => done((ended ??= `exit ${code ?? signal}`)))
  })
  holder.stdout.setEncoding('utf8').on('data', (text) => (said += String(text)))
  holder.stderr.setEncoding('utf8').on('data', (text) => (complained += String(text)))
  const expectHeld = () =>
    expect('The key file is not held', ended === null, { ended, said, complained })
  const release = async () => {
    if (ended === null) {
      holder.kill()
    }
    await end
  }
  try {
    await until('the key file to be held', 60, () => {
      expectHeld()
      return said.split(/\r?\n/).includes('orca-check-held')
    })
  } catch (error) {
    await release()
    throw error
  }
  return { expectHeld, release }
}

/** Another program holds the key file: removing the settings fails, says so and leaves them. */
async function keepsWhatItCannotDelete(url) {
  const before = readFileSync(keyFile)
  const holder = await holdKeyFile()
  try {
    const failure = await rpc('gitSources.wiki.model.clear').then(
      () => null,
      (error) => String(error)
    )
    holder.expectHeld()
    expect(
      'Why the held key file was not deleted',
      failure !== null &&
        /\b(?:EBUSY|EPERM|EACCES)\b/.test(failure) &&
        failure.includes(basename(keyFile)),
      failure
    )
    expect('The key file changed', readFileSync(keyFile).equals(before), keyFile)
    const { settings } = await rpc('gitSources.wiki.model.status')
    expect('The settings after a failed removal', settings?.hasApiKey === true, settings)
  } finally {
    await holder.release()
  }
  await rpc('gitSources.wiki.model.clear')
  const { settings } = await rpc('gitSources.wiki.model.status')
  expect('The removed settings', settings === null && !existsSync(keyFile), settings)
  await rpc('gitSources.wiki.model.save', model(url))
  await indexed()
  pass('a key file in use is reported as not deleted, and deleted once it is free')
}

// A shell that runs any part of these names makes a folder, or reads another page.
const NAMES = [
  '가 $(mkdir ran-a) 문서.md',
  '나 `mkdir ran-b` 문서.md',
  '다 %PATH% & mkdir ran-c & 문서.md',
  "라 $HOME ! 'x' ; mkdir ran-d ; 문서.md"
]
const inSh = (ref) => `"\${ORCA_CLI_COMMAND:-orca}" wiki read ${ref}`
const SHELLS = windows
  ? [
      {
        file: 'read.ps1',
        shell: 'powershell.exe',
        command: (ref) => `& $env:ORCA_CLI_COMMAND wiki read ${ref}`
      },
      {
        file: 'read.cmd',
        shell: 'cmd.exe',
        command: (ref) => `@"%ORCA_CLI_COMMAND%" wiki read ${ref}`
      },
      { file: 'read.sh', shell: 'C:\\Program Files\\Git\\bin\\bash.exe', command: inSh }
    ]
  : [{ file: 'read.sh', shell: '/bin/sh', command: inSh }]
const SHELL_ARGS = {
  'powershell.exe': ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'],
  'cmd.exe': ['/d', '/c']
}

/** Reads each page, and reads on, in the shells an agent uses, by what a search and a page print. */
async function readsByNumber(gitServer, server) {
  const at = join(folder, 'shells')
  mkdirSync(at, { recursive: true })
  await orca.publish(
    'names.wiki',
    Object.fromEntries(
      NAMES.map((name, index) => [name, `FIRST-${index}\n${'x '.repeat(3_500)}\nLAST-${index}\n`])
    )
  )
  const { source } = await rpc('gitSources.add', {
    url: `${gitServer.url}/team/names.wiki.git`,
    parts: { skills: false, mcp: false, wiki: true }
  })
  await indexed()
  const refsIn = (found) => [...found.matchAll(/^ *ref: (.*)$/gm)].map(([, ref]) => ref.trim())
  const byMeaning = await search('FIRST')
  expect('Names by meaning', byMeaning.includes('검색 방식: 뜻 검색'), byMeaning)
  const refs = refsIn(byMeaning)
  await server.close()
  const byKeywords = await search('FIRST')
  expect('Names by keywords', byKeywords.includes('검색 방식: 키워드'), byKeywords)
  const known = refsIn(byKeywords).toSorted()
  expect(
    'The numbers of the pages',
    known.length === NAMES.length &&
      [...known, ...refs].every((ref) => /^doc-[0-9a-f]{16}$/.test(ref)) &&
      known.some((ref) => refs.includes(ref)),
    { known, refs }
  )
  for (const { file, shell, command } of SHELLS) {
    const read = async (ref) => {
      writeFileSync(join(at, file), `${command(ref)}\n`)
      return run(shell, [...(SHELL_ARGS[shell] ?? []), join(at, file)], {
        cwd: at,
        env: { ...env, ORCA_CLI_COMMAND: cli }
      })
    }
    const pages = []
    for (const ref of known) {
      const first = await read(ref)
      const page = /FIRST-(\d)/.exec(first)?.[1]
      const more = /wiki read (doc-[0-9a-f]{16} --offset \d+)\]/.exec(first)?.[1]
      expect(`The first part in ${shell}`, page && more?.startsWith(ref), first.slice(-400))
      const rest = await read(more)
      expect(`The rest in ${shell}`, rest.includes(`LAST-${page}`), rest.slice(-400))
      pages.push(page)
    }
    expect(`The pages in ${shell}`, pages.toSorted().join() === '0,1,2,3', pages)
    expect(
      `What ${shell} ran`,
      readdirSync(at).every((name) => !name.startsWith('ran')),
      at
    )
  }
  await rpc('gitSources.remove', { id: source.id })
  pass(`pages whose names hold commands are read by number in ${SHELLS.length} shell(s)`)
}

async function check(gitServer) {
  const { id, modelPort } = orca.state()
  const proxied = []
  const proxy = createServer((request, response) => {
    proxied.push(`${request.method} ${request.url}`)
    response.writeHead(502).end()
  }).on('connect', (request, socket) => {
    proxied.push(`CONNECT ${request.url}`)
    socket.on('error', () => undefined).destroy()
  })
  const proxyPort = await listen(proxy)
  const proxyUrl = `http://127.0.0.1:${proxyPort}`
  const proxies = {
    ...Object.fromEntries(
      ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'].flatMap((name) => [
        [name, proxyUrl],
        ...(windows ? [] : [[name.toLowerCase(), proxyUrl]])
      ])
    ),
    // The Git server answers at this name, the model servers at others.
    NO_PROXY: 'localhost'
  }
  let server = await startModelServer(modelPort)
  const port = server.port
  const url = `http://127.0.0.1:${port}`
  await systemProxy(proxyPort)
  await orca.start(proxies)

  expect('The repository was lost', (await sources())[0]?.id === id, await sources())
  const kept = await rpc('gitSources.wiki.model.status')
  expect('The settings were lost', kept.settings?.hasApiKey === true, kept)
  await indexed()
  const read = server.documents()
  expect(
    'More than the changed page was read again',
    read.every((text) => /도구/.test(text)),
    read
  )
  const atOnce = await search(QUESTION)
  expect('Search after the upgrade', atOnce.includes('검색 방식: 뜻 검색'), atOnce)
  pass(`the upgrade kept the wiki, settings and index; the model read ${read.length} part(s) again`)

  const { mcp, enabled_providers: providers } = await openCodeConfig()
  expect('OpenCode did not get the MCP server', mcp?.notes && providers?.includes('local'), {
    mcp,
    providers
  })
  pass('OpenCode in a terminal has the MCP server and only the internal provider')

  const tried = await rpc('gitSources.wiki.model.check', model(url))
  expect('The connection check failed', tried.ok && tried.dimensions === 4, tried)
  const outside = await rpc('gitSources.wiki.model.save', model('http://8.8.8.8:4000'))
  expect('An outside address', outside.refused?.code === 'external-address', outside)
  await rpc('gitSources.wiki.model.save', model(url))
  await indexed()
  const byMeaning = await search(QUESTION)
  expect(
    'Search by meaning',
    byMeaning.includes('검색 방식: 뜻 검색') && byMeaning.includes('매주 화요일'),
    byMeaning
  )
  const question = server.asked.at(-1)
  expect(
    'The question sent',
    question.input[0] === `q: ${QUESTION}` && question.authorization === `Bearer ${KEY}`,
    question
  )
  expect('The proxy was used for the model', !proxied.join().includes(`:${port}`), proxied)
  pass('settings, index and search by meaning, straight past the proxies')

  const sealed = readFileSync(keyFile, 'utf8')
  const bytes = Buffer.from(sealed.slice(sealed.lastIndexOf(':') + 1), 'base64')
  expect(
    'The key file is not encrypted',
    /:encrypted:/.test(sealed) && !bytes.includes(KEY) && !bytes.includes('127.0.0.1'),
    sealed.slice(0, 60)
  )
  if (windows) {
    // Chromium seals the values with a key of its own, which only this Windows account can open.
    const { os_crypt: sealing } = JSON.parse(readFileSync(join(userData, 'Local State'), 'utf8'))
    const kept = Buffer.from(sealing.encrypted_key, 'base64').subarray(0, 5).toString()
    expect(
      'Windows data protection',
      kept === 'DPAPI' && /^v1\d$/.test(bytes.subarray(0, 3).toString()),
      kept
    )
    await keepsWhatItCannotDelete(url)
  }
  pass('the address and key are saved encrypted')

  if (tlsHost) {
    const tls = createSecureServer(
      {
        key: readFileSync(join(folder, 'tls-key.pem')),
        cert: readFileSync(join(folder, 'tls-cert.pem'))
      },
      server.answer
    )
    const unknown = createSecureServer(createSelfSignedCertForHost(tlsHost), server.answer)
    const securePort = await listen(tls)
    const trusted = await rpc(
      'gitSources.wiki.model.check',
      model(`https://${tlsHost}:${securePort}`)
    )
    expect('HTTPS with a certificate the system trusts', trusted.ok, trusted)
    const refused = await rpc(
      'gitSources.wiki.model.check',
      model(`https://${tlsHost}:${await listen(unknown)}`)
    )
    expect('HTTPS with an unknown certificate', refused.code === 'certificate', refused)
    expect('The proxy was used for HTTPS', !proxied.join().includes(tlsHost), proxied)
    tls.close()
    unknown.close()
    pass('HTTPS trusts the certificate installed in the system and refuses an unknown one')
  }

  server.silent = true
  const slow = await search(QUESTION)
  expect('A silent server', slow.includes('모델 서버가 제때 답하지 않음'), slow)
  await server.close()
  await orca.stop()
  await orca.start(proxies)
  const status = await rpc('gitSources.wiki.model.status')
  expect('The settings after a restart', status.settings?.hasApiKey === true, status)
  await indexed()
  const down = await search('연차')
  expect(
    'A stopped server',
    down.includes('모델 서버에 연결하지 못함') && down.includes('휴가-규정.md'),
    down
  )
  server = await startModelServer(port)
  await until('search by meaning to return', 40, async () =>
    (await search(QUESTION)).includes('검색 방식: 뜻 검색')
  )
  const authorized = server.asked.every(({ authorization }) => authorization === `Bearer ${KEY}`)
  expect('After the restart', server.documents().length === 0 && authorized, server.asked)
  pass('keywords while the server is down, then meaning again, with the saved key and index')

  const { source } = await rpc('gitSources.add', {
    url: `${gitServer.url}/team/second.wiki.git`,
    parts: { skills: false, mcp: false, wiki: true }
  })
  await indexed()
  const both = readdirSync(indexFolder).toSorted()
  expect(
    'Two indexes',
    both.join() ===
      [id, source.id]
        .map((one) => `${one}.vec`)
        .toSorted()
        .join(),
    both
  )
  await rpc('gitSources.remove', { id: source.id })
  await until('the removed index to go', 10, () => readdirSync(indexFolder).join() === `${id}.vec`)
  pass('removing a repository deletes its index and no other')
  await readsByNumber(gitServer, server)
  await systemProxy(0)
  proxy.close()
}

async function rollback() {
  const { id, modelPort } = orca.state()
  const server = await startModelServer(modelPort)
  await orca.start()
  expect('The repository was lost', (await sources())[0]?.id === id, await sources())
  await until('search by meaning after going back', 60, async () =>
    (await search(QUESTION)).includes('검색 방식: 뜻 검색')
  )
  await server.close()
  const found = await search('화요일')
  expect('Keywords after going back', found.includes('운영-안내.md'), found)
  await orca.publish('agents.wiki', { '운영-안내.md': DEPLOY.replace('화요일', '수요일') })
  await rpc('gitSources.refresh', { id })
  const refreshed = await search('수요일')
  expect('A refresh after going back', refreshed.includes('운영-안내.md'), refreshed)
  const list = JSON.stringify((await sources())[0])
  expect('The repository has a problem', !/edited|name-taken/.test(list), list)
  pass('the release before reads, searches and refreshes the wiki after the upgrade is undone')
}

await runPhase(orca, { seed, check, rollback }, phase, () => systemProxy(0))
