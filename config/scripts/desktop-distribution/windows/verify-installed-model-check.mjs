// Sets up an installed Orca as a person on a company computer would, through its hidden window: the
// guides it ships, what it says without the CLIs, and the company model check with the real CLIs
// against a stand-in model server on this computer. Phases, in order:
//   without   no CLI is installed: the company installer is offered, nothing from the internet
//   connected the CLIs in ORCA_CHECK_REAL_CLIS, set up from the shipped examples
//   canceled  the same against a server that never answers: canceling ends every process it started
// Usage: node verify-installed-model-check.mjs <phase> <work folder> <user data> <orca cli> <app> [app arguments...]
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { startMockModelServer } from '../../../../src/main/model-connection-check/mock-model-server.test-fixture.ts'
import {
  expect,
  installedOrca,
  openWindow,
  pass,
  run,
  runPhase,
  until,
  windows
} from './installed-orca-session.mjs'
import {
  describeProcess,
  endsWithin,
  listProcesses,
  processesUnder,
  startedFor,
  stillRunning
} from './agent-process-tree.mjs'

const [phase, ...where] = process.argv.slice(2)
const orca = installedOrca(where)
const shots = join(orca.folder, 'screens')
const project = join(orca.folder, 'sample project')
mkdirSync(shots, { recursive: true })
mkdirSync(project, { recursive: true })
const docs = join(dirname(orca.cli), '..', 'docs')
const KEY = 'check-key-1f6c'
const AGENTS = ['Claude', 'OpenCode']
/** What an install from the internet would look like in any words Orca shows. */
const INTERNET_INSTALL =
  /npm (?:i|install)\b|\bcurl\b|\bwget\b|\birm\b|install\.(?:sh|ps1)|winget|brew install|claude\.ai|opencode\.ai/i

let browser
let page
async function open(env) {
  ;({ browser, page } = await openWindow(orca, env))
}
const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) })
const words = () => page.locator('body').innerText()

async function openAgentSettings() {
  await page.getByRole('button', { name: '설정', exact: true }).first().click()
  await page.getByRole('menuitem', { name: /^설정/ }).click()
  await page.getByRole('button', { name: '에이전트', exact: true }).first().click()
  await page.getByText('사내 모델 연결 확인', { exact: true }).first().waitFor()
}
/** Adds a project once, and opens a chat with `agent` from the new tab menu. */
async function openChat(agent) {
  const { repos } = await orca.rpc('repo.list')
  if (!repos.some(({ path }) => path === project)) {
    await run(orca.cli, ['repo', 'add', '--path', project, '--kind', 'folder', '--json'], {
      env: orca.env
    })
  }
  const tour = page.getByRole('button', { name: '둘러보기 건너뛰기' })
  await page.getByText('sample project', { exact: true }).first().click()
  if (await tour.isVisible()) {
    await tour.click()
  }
  await page.getByRole('button', { name: '새 탭', exact: true }).first().click()
  await page
    .getByRole('menuitem', { name: new RegExp(`^${agent}`) })
    .first()
    .click()
}

async function without() {
  const guides = ['setup', 'claude', 'opencode', 'git-sources'].map(
    (name) => `closed-network-${name}.ko.md`
  )
  const examples = ['claude-settings', 'opencode', 'mcp', 'orca-managed-settings'].map(
    (name) => `closed-network-examples/${name}.example.json`
  )
  const missing = [...guides, ...examples].filter((file) => !existsSync(join(docs, file)))
  expect('Guides that were not installed', missing.length === 0, missing)
  for (const file of guides) {
    expect(`${file} is not in Korean`, /[가-힣]/.test(readFileSync(join(docs, file), 'utf8')), file)
  }
  examples.forEach((file) => JSON.parse(readFileSync(join(docs, file), 'utf8')))
  pass(`${guides.length} Korean guides and ${examples.length} examples are installed with Orca`)

  const installers = join(orca.folder, '사내 설치 파일')
  mkdirSync(installers, { recursive: true })
  await open({ ORCA_AGENT_INSTALLER_LOCATION: installers })
  for (const agent of AGENTS) {
    await openChat(agent)
    await page
      .getByText(
        new RegExp(`이 PC에 ${agent}이\\(가\\) 설치되어 있지 않습니다. 사내에서 받은 설치 파일`)
      )
      .first()
      .waitFor()
    await shot(`without-${agent}`)
    const shown = await words()
    expect(`An install from the internet for ${agent}`, !INTERNET_INSTALL.test(shown), shown)
  }
  const installer = page.getByRole('button', { name: '설치 파일 위치 열기' }).last()
  await installer.waitFor()
  // It opens a folder window, so only on a computer nobody works at.
  if (windows) {
    await installer.click()
    await page.getByRole('button', { name: '다시 확인', exact: true }).last().waitFor()
    await shot('without-opened')
  }
  await openAgentSettings()
  const shown = await words()
  expect('An install from the internet in the settings', !INTERNET_INSTALL.test(shown), shown)
  for (const agent of AGENTS) {
    await page.getByRole('button', { name: `${agent} 연결 확인`, exact: true }).click()
  }
  const refusals = page.getByText(/^프로그램이 설치되어 있지 않거나 Orca가 찾지 못했습니다/)
  await refusals.nth(1).waitFor({ timeout: 60_000 })
  await shot('without-settings')
  pass('without the CLIs, chats and settings point to the company installer, never the internet')
}

/** Adds the shipped examples to the settings the CLIs read, with this check's model server as the
 *  company's, and returns what puts those settings back. */
function writeExamples(url) {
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

/** Presses the check of each agent and waits for `outcome` in its row. */
async function check(name, outcome) {
  await openAgentSettings()
  for (const agent of AGENTS) {
    await page.getByRole('button', { name: `${agent} 연결 확인`, exact: true }).click()
  }
  for (const agent of AGENTS) {
    // The button turns into Cancel while it runs.
    await page
      .getByRole('button', { name: `${agent} 연결 확인`, exact: true })
      .waitFor({ timeout: 240_000 })
  }
  await shot(name)
  const rows = await page
    .getByRole('status')
    .filter({ hasText: '사내 모델 주소에 연결' })
    .allInnerTexts()
  expect(`The ${name} check`, rows.length === 2 && rows.every(outcome), rows)
}

async function connected() {
  const clis = process.env.ORCA_CHECK_REAL_CLIS
  expect('The folder of the CLIs', clis && existsSync(clis), clis)
  const server = await startMockModelServer('ok', { key: KEY })
  const removeExamples = writeExamples(server.url)
  const env = (key) => ({
    PATH: `${clis}${delimiter}${orca.env.PATH}`,
    ANTHROPIC_AUTH_TOKEN: key,
    LITELLM_API_KEY: key
  })
  try {
    await open(env(KEY))
    await check('connected', (row) => row.match(/정상/g)?.length === 3)
    const spoken = new Set(server.requests.filter(({ keyed }) => keyed).map(({ path }) => path))
    expect(
      'What the model server was asked',
      [...spoken].some((path) => path.endsWith('/messages')) &&
        [...spoken].some((path) => path.endsWith('/chat/completions')),
      [...spoken]
    )
    pass('the real Claude Code and OpenCode answer and read a file through the company model check')

    await browser.close()
    await orca.stop()
    // Claude Code tries a refused key ten times over minutes unless told otherwise.
    await open({ ...env('wrong-key-77aa'), CLAUDE_CODE_MAX_RETRIES: '1' })
    await check('wrong-key', (row) => /서버가 키를 받아 주지 않았습니다/.test(row))
    expect('The key is on the screen', !/wrong-key-77aa|check-key/.test(await words()), '')
    pass('a wrong key is named as such for both, without showing it')

    await page.getByRole('button', { name: '앱으로 돌아가기' }).click()
    await openChat('OpenCode')
    await page.locator('[contenteditable=true]:visible').last().click()
    await page.keyboard.type('안녕하세요')
    await page.keyboard.press('Enter')
    await page
      .getByRole('button', { name: '설정 열기', exact: true })
      .first()
      .click({ timeout: 60_000 })
    const section = page.getByText('사내 모델 연결 확인', { exact: true }).last()
    await until('the settings to show the check', 20, () =>
      section.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect()
        return top >= 0 && bottom <= globalThis.innerHeight
      })
    )
    await shot('from-chat')
    pass('a chat the key failed opens the settings at the check')
  } finally {
    removeExamples()
    await server.close()
  }
}

/** Presses the check of each agent against a server that never answers, then cancels one after the
 *  other: the processes started for that agent, and theirs, end while the other's go on. */
async function canceled() {
  const clis = process.env.ORCA_CHECK_REAL_CLIS
  expect('The folder of the CLIs', clis && existsSync(clis), clis)
  const packages = dirname(clis)
  const agents = [
    {
      agent: 'Claude',
      at: [join(packages, '@anthropic-ai'), join(clis, 'claude')],
      asks: '/messages'
    },
    {
      agent: 'OpenCode',
      at: [join(packages, '@opencode'), join(clis, 'opencode')],
      asks: '/chat/completions'
    }
  ]
  const server = await startMockModelServer('hang', { key: KEY })
  const removeExamples = writeExamples(server.url)
  try {
    await open({
      PATH: `${clis}${delimiter}${orca.env.PATH}`,
      ANTHROPIC_AUTH_TOKEN: KEY,
      LITELLM_API_KEY: KEY
    })
    await openAgentSettings()
    // Orca asks each CLI its version as it starts.
    await until(
      'the CLIs to be idle',
      60,
      async () => processesUnder(await listProcesses(), [packages]).length === 0
    )
    for (const { agent } of agents) {
      await page.getByRole('button', { name: `${agent} 연결 확인`, exact: true }).click()
    }
    await until('both to wait for the model', 120, () =>
      agents.every(({ asks }) => server.requests.some(({ path }) => path.endsWith(asks)))
    )
    const listed = await listProcesses()
    const started = new Map(
      agents.map(({ agent, at }) => [agent, startedFor(listed, at, orca.app)])
    )
    for (const [agent, processes] of started) {
      expect(
        `Processes of the ${agent} check`,
        processes.length > 0,
        processesUnder(listed, [packages])
      )
      console.log(`${agent}:\n${processes.map(describeProcess).join('\n')}`)
    }
    const shared = started.get('Claude').filter((one) => started.get('OpenCode').includes(one))
    expect('Processes counted for both agents', shared.length === 0, shared)
    await shot('canceling')

    for (const [index, { agent, at }] of agents.entries()) {
      await page.getByRole('button', { name: '취소', exact: true }).first().click()
      await page.getByRole('button', { name: `${agent} 연결 확인`, exact: true }).waitFor()
      let left = []
      const gone = await endsWithin(20, async () => {
        const now = await listProcesses()
        left = [...stillRunning(started.get(agent), now), ...processesUnder(now, at)]
        for (const { agent: other } of agents.slice(index + 1)) {
          const running = stillRunning(started.get(other), now)
          expect(`Canceling ${agent} ended the ${other} check`, running.length > 0, running)
        }
        return left.length === 0
      })
      expect(`Processes left by the canceled ${agent} check`, gone, left)
      pass(`canceling ended all ${started.get(agent).length} processes of the ${agent} check`)
    }
    await shot('canceled')
  } finally {
    removeExamples()
    await server.close()
  }
}

await runPhase(orca, { without, connected, canceled }, phase, async () => {
  if (process.exitCode && page) {
    await shot(`failed-${phase}`).catch(() => undefined)
    console.error(await words().catch(() => ''))
  }
  await browser?.close().catch(() => undefined)
})
