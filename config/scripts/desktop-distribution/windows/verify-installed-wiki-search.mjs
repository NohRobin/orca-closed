// Runs an installed Orca through the team wiki's search by meaning, with a stand-in model server, Git
// server and OpenCode on this computer. One phase per installed version, on the same user data:
//   seed      the release before: registers a repository and finds a page by keywords
//   check     the new build: settings, index, search, proxies, HTTPS, outage, restart, removal
//   rollback  the release before again: still reads and refreshes what is registered
// Usage: node verify-installed-wiki-search.mjs <phase> <work folder> <user data> <orca cli> <app> [app arguments...]
// ORCA_CHECK_TLS_HOST names a host that leads to this computer and whose certificate, tls-cert.pem in
// the work folder, the operating system trusts; `certificate` as the phase writes that file.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runProcess, spawnProcess } from '@orca/process-host'
import { startGitHttpTestServer } from '../../../../src/main/git-sources/git-http-test-server.ts'
import { createSelfSignedCertForHost } from '../../../../src/main/network/node-env-proxy-fetch.test-fixture.ts'

const [phase, work, userData, cli, app, ...appArgs] = process.argv.slice(2)
const windows = process.platform === 'win32'
const folder = resolve(work)
const served = join(folder, 'served')
const bin = join(folder, 'bin')
const records = join(folder, 'records')
const project = join(folder, 'sample project')
const stateFile = join(folder, 'state.json')
const indexFolder = join(userData, 'git-sources', 'wiki-index')
const keyFile = join(homedir(), '.orca', 'wiki-search-model.enc')
const skillFile = join(homedir(), '.agents', 'skills', 'orca-wiki', 'SKILL.md')
const tlsHost = process.env.ORCA_CHECK_TLS_HOST
const KEY = 'sk-installed-check-key'
const QUESTION = '새 버전 출시는 언제 하나요?'
const DEPLOY = '# 개요\n서비스 안내\n\n## 일정\n릴리스는 매주 화요일 오후 3시다.\n'
const LEAVE = '# 신청\n연차는 3일 전에 신청한다.\n'
const TOPICS = [/배포|릴리스|출시/, /연차|휴가/, /VPN|원격/]

for (const path of [served, bin, records, project]) {
  mkdirSync(path, { recursive: true })
}

const pass = (what) => console.log(`PASS ${what}`)
function expect(what, held, found) {
  if (!held) {
    throw new Error(`${what}: ${JSON.stringify(found)}`)
  }
}
async function run(program, args, options = {}) {
  const result = await runProcess({ program, args, timeoutMs: 60_000, ...options })
  if (result.code !== 0) {
    throw new Error(`${program} ${args[0]} failed: ${result.stdout}${result.stderr}`)
  }
  return result.stdout
}
async function until(what, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(200)) {
    const found = await check()
    if (found) {
      return found
    }
  }
  throw new Error(`Timed out: ${what}`)
}
async function listen(server, port = 0) {
  await new Promise((done, failed) =>
    server.once('error', failed).listen(port, '127.0.0.1', () => done())
  )
  return server.address().port
}

if (phase === 'certificate') {
  const { key, cert } = createSelfSignedCertForHost(tlsHost)
  writeFileSync(join(folder, 'tls-key.pem'), key)
  writeFileSync(join(folder, 'tls-cert.pem'), cert)
  process.exit(0)
}

/** A repository of one commit holding `files`, served as `team/<name>.git`. */
async function publish(name, files) {
  const at = join(folder, 'authored', name)
  const git = (...args) =>
    run('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
      cwd: at
    })
  if (!existsSync(at)) {
    mkdirSync(at, { recursive: true })
    await git('init', '--quiet', '-b', 'main')
    await git('init', '--quiet', '--bare', '-b', 'main', join(served, 'team', `${name}.git`))
  }
  for (const [file, text] of Object.entries(files)) {
    writeFileSync(join(at, file), text)
  }
  await git('add', '-A')
  await git('commit', '--quiet', '-m', 'change')
  await git('push', '--quiet', join(served, 'team', `${name}.git`), 'HEAD:main')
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

const env = {
  ...process.env,
  PATH: `${bin}${delimiter}${process.env.PATH}`,
  ORCA_BACKGROUND_LAUNCH: '1'
}
let desktop
async function startOrca(extraEnv = {}) {
  desktop = spawnProcess({
    program: app,
    args: appArgs,
    env: { ...env, ...extraEnv },
    stdio: 'ignore'
  })
  await until('Orca to become ready', 120, () =>
    runProcess({ program: cli, args: ['status', '--json'], env, timeoutMs: 30_000 }).then(
      ({ stdout }) => /"reachable":\s*true/.test(stdout),
      () => false
    )
  )
}
async function stopOrca() {
  if (windows) {
    for (const force of [[], ['/F']]) {
      await runProcess({ program: 'taskkill.exe', args: [...force, '/IM', 'Orca.exe'] })
      await delay(3_000)
    }
  } else if (desktop) {
    const ended = new Promise((done) => desktop.once('exit', done))
    desktop.kill()
    await ended
  }
  desktop = undefined
}

/** One request over Orca's own local connection, for settings that have no command. */
async function rpc(method, params = {}) {
  const { transports, authToken } = JSON.parse(
    readFileSync(join(userData, 'orca-runtime.json'), 'utf8')
  )
  const { endpoint } = transports.find(({ kind }) => ['unix', 'named-pipe'].includes(kind))
  const answer = await new Promise((done, failed) => {
    let text = ''
    const socket = createConnection(endpoint, () =>
      socket.write(`${JSON.stringify({ id: 'check', authToken, method, params })}\n`)
    )
    socket.setTimeout(60_000, () => socket.destroy(new Error(`${method} did not answer`)))
    socket.setEncoding('utf8').on('error', failed)
    socket.on('data', (chunk) => {
      text += String(chunk)
      for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n')) {
        const frame = JSON.parse(text.slice(0, end) || '{}')
        text = text.slice(end + 1)
        if (frame.id === 'check') {
          socket.end()
          done(frame)
        }
      }
    })
  })
  if (!answer.ok) {
    throw new Error(`${method} failed: ${JSON.stringify(answer.error)}`)
  }
  return answer.result
}
const search = (question) => run(cli, ['wiki', 'search', question], { env })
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

const asked = []
let silent = false
function answerModel(request, response) {
  let text = ''
  request.setEncoding('utf8').on('data', (chunk) => (text += String(chunk)))
  request.on('end', () => {
    const { input } = JSON.parse(text)
    asked.push({ input, authorization: request.headers.authorization })
    if (silent) {
      return
    }
    const data = input.map((one, index) => ({
      index,
      embedding: [...TOPICS.map((topic) => (topic.test(one) ? 1 : 0.1)), 0.1]
    }))
    response.end(JSON.stringify({ data }))
  })
}
const documents = () => asked.flatMap(({ input }) => input).filter((text) => text.startsWith('d: '))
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
  await publish('agents', { 'README.md': 'sample' })
  await publish('agents.wiki', { '운영-안내.md': DEPLOY, '휴가-규정.md': LEAVE })
  await publish('second.wiki', { 'Home.md': '# VPN\n원격 접속 안내\n' })

  await startOrca()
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
  console.log(`NOTE OpenCode in the release before got the MCP server: ${Boolean(mcp?.notes)}`)
  writeFileSync(
    stateFile,
    JSON.stringify({ id: source.id, port: new URL(gitServer.url).port, refs: found })
  )
  pass('the release before registered a repository and found its page by keywords')
}

async function check(gitServer) {
  const { id } = JSON.parse(readFileSync(stateFile, 'utf8'))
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
  let modelServer = createServer(answerModel)
  const port = await listen(modelServer)
  const url = `http://127.0.0.1:${port}`
  await systemProxy(proxyPort)
  await startOrca(proxies)

  expect('The repository was lost', (await sources())[0]?.id === id, await sources())
  const unset = await search('화요일')
  expect(
    'Before the settings',
    unset.includes('키워드 검색 (뜻 검색 모델을 설정하지 않음)') && unset.includes('운영-안내.md'),
    unset
  )
  pass('the upgrade kept the repository, and keywords find its page')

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
  const question = asked.at(-1)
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
  pass('the address and key are saved encrypted')

  if (tlsHost) {
    const tls = createSecureServer(
      {
        key: readFileSync(join(folder, 'tls-key.pem')),
        cert: readFileSync(join(folder, 'tls-cert.pem'))
      },
      answerModel
    )
    const unknown = createSecureServer(createSelfSignedCertForHost(tlsHost), answerModel)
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

  silent = true
  const slow = await search(QUESTION)
  expect('A silent server', slow.includes('모델 서버가 제때 답하지 않음'), slow)
  silent = false
  modelServer.closeAllConnections()
  await new Promise((done) => modelServer.close(done))
  await stopOrca()
  asked.length = 0
  await startOrca(proxies)
  const status = await rpc('gitSources.wiki.model.status')
  expect('The settings after a restart', status.settings?.hasApiKey === true, status)
  await indexed()
  const down = await search('연차')
  expect(
    'A stopped server',
    down.includes('모델 서버에 연결하지 못함') && down.includes('휴가-규정.md'),
    down
  )
  modelServer = createServer(answerModel)
  await listen(modelServer, port)
  await until('search by meaning to return', 40, async () =>
    (await search(QUESTION)).includes('검색 방식: 뜻 검색')
  )
  const authorized = asked.every(({ authorization }) => authorization === `Bearer ${KEY}`)
  expect('After the restart', documents().length === 0 && authorized, asked)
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
  await systemProxy(0)
  proxy.close()
  modelServer.closeAllConnections()
  modelServer.close()
}

async function rollback() {
  const { id } = JSON.parse(readFileSync(stateFile, 'utf8'))
  await startOrca()
  expect('The repository was lost', (await sources())[0]?.id === id, await sources())
  const found = await search('화요일')
  expect('Keywords after going back', found.includes('운영-안내.md'), found)
  await publish('agents.wiki', { '운영-안내.md': DEPLOY.replace('화요일', '수요일') })
  await rpc('gitSources.refresh', { id })
  const refreshed = await search('수요일')
  expect('A refresh after going back', refreshed.includes('운영-안내.md'), refreshed)
  const skill = readFileSync(skillFile, 'utf8')
  expect('The skill still describes search by meaning', !skill.includes('뜻 검색'), skill)
  const list = JSON.stringify(await sources())
  expect('The repository has a problem', !/edited|name-taken/.test(list), list)
  console.log(
    `NOTE left behind: ${[keyFile, indexFolder].filter((path) => existsSync(path)).join(', ')}`
  )
  pass('the release before reads, searches and refreshes the wiki after the upgrade is undone')
}

const phases = { seed, check, rollback }
let gitServer
try {
  const port = existsSync(stateFile) ? Number(JSON.parse(readFileSync(stateFile, 'utf8')).port) : 0
  gitServer = await startGitHttpTestServer(served, port)
  await phases[phase](gitServer)
} catch (error) {
  console.error(`FAIL ${phase}: ${error instanceof Error ? error.stack : String(error)}`)
  process.exitCode = 1
} finally {
  await systemProxy(0)
  await stopOrca()
  await gitServer?.close()
}
process.exit()
