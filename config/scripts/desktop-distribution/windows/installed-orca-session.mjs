// What the checks of an installed Orca share: starting and stopping it, its command line and local
// connection, and a Git server on this computer for the repositories it registers.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { runProcess, spawnProcess } from '@orca/process-host'
import { startGitHttpTestServer } from '../../../../src/main/git-sources/git-http-test-server.ts'

export const windows = process.platform === 'win32'

export const pass = (what) => console.log(`PASS ${what}`)
export function expect(what, held, found) {
  if (!held) {
    throw new Error(`${what}: ${JSON.stringify(found)}`)
  }
}
export async function run(program, args, options = {}) {
  const result = await runProcess({ program, args, timeoutMs: 60_000, ...options })
  if (result.code !== 0) {
    throw new Error(`${program} ${args[0]} failed: ${result.stdout}${result.stderr}`)
  }
  return result.stdout
}
export async function until(what, seconds, check) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(200)) {
    const found = await check()
    if (found) {
      return found
    }
  }
  throw new Error(`Timed out: ${what}`)
}
export async function listen(server, port = 0) {
  await new Promise((done, failed) =>
    server.once('error', failed).listen(port, '127.0.0.1', () => done())
  )
  return server.address().port
}

const TOPICS = [/배포|릴리스|출시/, /연차|휴가/, /VPN|원격/]

/** A model server that puts texts about one topic together, and what it was asked. */
export async function startModelServer(port) {
  const asked = []
  const model = { asked, silent: false }
  const server = createServer((request, response) => model.answer(request, response))
  model.answer = (request, response) => {
    let text = ''
    request.setEncoding('utf8').on('data', (chunk) => (text += String(chunk)))
    request.on('end', () => {
      const { input } = JSON.parse(text)
      asked.push({ input, authorization: request.headers.authorization })
      if (model.silent) {
        return
      }
      const data = input.map((one, index) => ({
        index,
        embedding: [...TOPICS.map((topic) => (topic.test(one) ? 1 : 0.1)), 0.1]
      }))
      response.end(JSON.stringify({ data }))
    })
  }
  model.port = await listen(server, port)
  model.documents = () =>
    asked.flatMap(({ input }) => input).filter((text) => text.startsWith('d: '))
  model.close = async () => {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
  return model
}

export function installedOrca([work, userData, cli, app, ...appArgs]) {
  const folder = resolve(work)
  const served = join(folder, 'served')
  const bin = join(folder, 'bin')
  const stateFile = join(folder, 'state.json')
  mkdirSync(served, { recursive: true })
  mkdirSync(bin, { recursive: true })
  const env = {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    ORCA_BACKGROUND_LAUNCH: '1'
  }
  const state = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {})
  let desktop

  return {
    folder,
    bin,
    env,
    cli,
    app,
    userData,
    state,
    keep: (more) => writeFileSync(stateFile, JSON.stringify({ ...state(), ...more })),
    /** The same address in every phase, as Orca knows its repositories by it. */
    startGitServer: () => startGitHttpTestServer(served, Number(state().port ?? 0)),
    servedAt: (name) => join(served, 'team', `${name}.git`),

    /** One commit holding `files` as they are, on `branch` of the repository `team/<name>.git`. */
    async publish(name, files, branch = 'main') {
      const at = join(folder, 'authored', name)
      const who = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid']
      const git = (...args) =>
        run('git', [...who, '-c', 'core.autocrlf=false', ...args], { cwd: at })
      if (!existsSync(at)) {
        mkdirSync(at, { recursive: true })
        await git('init', '--quiet', '-b', branch)
        await git('init', '--quiet', '--bare', '-b', 'main', join(served, 'team', `${name}.git`))
      }
      await git('checkout', '--quiet', '-B', branch)
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(at, file)), { recursive: true })
        writeFileSync(join(at, file), text)
      }
      await git('add', '-A')
      await git('commit', '--quiet', '-m', 'change')
      await git('push', '--quiet', join(served, 'team', `${name}.git`), `HEAD:${branch}`)
    },

    async start(extraEnv = {}, extraArgs = []) {
      desktop = spawnProcess({
        program: app,
        args: [...appArgs, ...extraArgs],
        env: { ...env, ...extraEnv },
        stdio: 'ignore'
      })
      await until('Orca to become ready', 120, () =>
        runProcess({ program: cli, args: ['status', '--json'], env, timeoutMs: 30_000 }).then(
          ({ stdout }) => /"reachable":\s*true/.test(stdout),
          () => false
        )
      )
    },
    async stop() {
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
    },

    /** One request over Orca's own local connection, for what has no command. */
    async rpc(method, params = {}) {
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
    },
    search: (question) => run(cli, ['wiki', 'search', question], { env })
  }
}

/** Starts Orca with its window hidden and works its page over the browser's debugging port, in Korean. */
export async function openWindow(orca, extraEnv = {}) {
  const reserved = createServer()
  const port = await listen(reserved)
  await new Promise((done) => reserved.close(done))
  await orca.start(extraEnv, [`--remote-debugging-port=${port}`])
  const browser = await until('the window to answer', 60, () =>
    chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null)
  )
  const page = await until('the window', 60, async () => {
    for (const one of browser.contexts().flatMap((context) => context.pages())) {
      if (await one.evaluate(() => 'api' in globalThis).catch(() => false)) {
        return one
      }
    }
  })
  page.setDefaultTimeout(20_000)
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.evaluate(() => globalThis.api.settings.set({ uiLanguage: 'ko', theme: 'light' }))
  await page.reload()
  await page.getByRole('button', { name: '위키', exact: true }).first().waitFor()
  // A new computer's first window is covered by the welcome steps until someone puts them off.
  const { closedAt } = await page.evaluate(() => globalThis.api.onboarding.get())
  if (closedAt === null) {
    await page.getByRole('button', { name: '나중에 설정', exact: true }).click()
    await page.locator('[data-onboarding-overlay]').waitFor({ state: 'detached' })
  }
  return { browser, page }
}

/** Adds the shipped examples to the settings the CLIs read, with this check's model server as the
 *  company's, and returns what puts those settings back. */
export function writeExamples(docs, url) {
  const example = (name) =>
    JSON.parse(readFileSync(join(docs, 'closed-network-examples', name), 'utf8'))
  const claude = example('claude-settings.example.json')
  claude.env.ANTHROPIC_BASE_URL = url
  const openCode = example('opencode.example.json')
  openCode.provider['internal-litellm'].options.baseURL = `${url}/v1`
  const before = new Map()
  for (const [file, settings] of [
    [join(homedir(), '.claude', 'settings.json'), claude],
    [join(homedir(), '.config', 'opencode', 'opencode.json'), openCode]
  ]) {
    const saved = existsSync(file) ? readFileSync(file, 'utf8') : null
    before.set(file, saved)
    mkdirSync(dirname(file), { recursive: true })
    // Orca keeps hooks of its own in Claude Code's settings.
    writeFileSync(file, JSON.stringify({ ...JSON.parse(saved ?? '{}'), ...settings }, null, 2))
  }
  return () => {
    for (const [file, saved] of before) {
      if (saved === null) {
        rmSync(file, { force: true })
      } else {
        writeFileSync(file, saved)
      }
    }
  }
}

/** Runs the named phase with a Git server, and leaves nothing running. */
export async function runPhase(orca, phases, phase, cleanUp = async () => undefined) {
  let gitServer
  try {
    gitServer = await orca.startGitServer()
    await phases[phase](gitServer)
  } catch (error) {
    console.error(`FAIL ${phase}: ${error instanceof Error ? error.stack : String(error)}`)
    process.exitCode = 1
  } finally {
    await cleanUp()
    await orca.stop()
    await gitServer?.close()
  }
  process.exit()
}
