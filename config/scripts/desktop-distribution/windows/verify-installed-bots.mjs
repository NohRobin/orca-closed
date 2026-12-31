// Works the bots of an installed Orca as a person would, through its hidden window, with the real Claude
// Code in ORCA_CHECK_REAL_CLIS against a stand-in model server on this computer: bots made from the
// shipped templates, the list's areas, and the wiki panel beside a bot's chat.
// Usage: node verify-installed-bots.mjs <work folder> <user data> <orca cli> <app> [app arguments...]
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { startMockModelServer } from '../../../../src/main/model-connection-check/mock-model-server.test-fixture.ts'
import {
  expect,
  installedOrca,
  openWindow,
  pass,
  runPhase,
  writeExamples
} from './installed-orca-session.mjs'

const orca = installedOrca(process.argv.slice(2))
const { rpc } = orca
const shots = join(orca.folder, 'screens')
mkdirSync(shots, { recursive: true })
const KEY = 'check-key-5e2b'
const DOCUMENTS = '문서 전용'
const CODE = '코드 분석'
const WIKI_ANSWER = '사용일 5일 전까지 신청합니다.'
const LEAVE = '# 휴가 신청\n\n사용일 5일 전까지 신청한다.\n'

let browser
let page
let wikiRef
const shot = (name) => page.screenshot({ path: join(shots, `bots-${name}.png`) })

/** What the bot does is decided by the last thing said to it. */
function answer(messages, tools) {
  const said = JSON.stringify(messages.at(-1) ?? '')
  if (said.includes('tool_result')) {
    return { text: WIKI_ANSWER }
  }
  if (said.includes('기다려 줘') && tools.length > 0) {
    return null
  }
  if (said.includes('골라 줘') && tools.includes('AskUserQuestion')) {
    const options = ['화요일', '목요일'].map((label) => ({ label, description: `${label}에 배포` }))
    const questions = [
      { question: '언제 배포할까요?', header: '배포일', multiSelect: false, options }
    ]
    return { tool: { name: 'AskUserQuestion', input: JSON.stringify({ questions }) } }
  }
  const shell = tools.find((name) => name === 'Bash') ?? tools.find((name) => name === 'PowerShell')
  if (said.includes('위키에서') && shell) {
    const launcher = shell === 'Bash' ? '"$ORCA_CLI_COMMAND"' : '& $env:ORCA_CLI_COMMAND'
    const command = `${launcher} wiki read ${wikiRef}`
    return { tool: { name: shell, input: JSON.stringify({ command, description: '위키 읽기' }) } }
  }
  return { text: '안녕하세요.' }
}

const botTitle = (scope, name) =>
  scope
    .locator('[data-worktree-title-inline-rename]')
    .filter({ hasText: new RegExp(`^(?:읽지 않음:)?${name}$`) })
    .first()
const inZone = (zone, name) => botTitle(page.locator(`[data-bot-zone="${zone}"]`), name)
/** The list holds still under the pointer, so it leaves first. */
async function movesTo(zone, name) {
  await page.mouse.move(700, 300)
  await inZone(zone, name).waitFor({ timeout: 90_000 })
}

async function fromTemplate(name) {
  await page
    .getByRole('button', { name: /^새 봇/ })
    .first()
    .click()
  await page
    .getByRole('menuitem', { name: /^새 봇/ })
    .first()
    .hover()
  await page.getByRole('menuitem', { name: '템플릿 둘러보기' }).click()
  const templates = page.getByRole('dialog', { name: '봇 템플릿', exact: true })
  await templates.getByRole('option', { name: new RegExp(`^${name}`) }).click()
  await shot(`template-${name}`)
  await templates.getByRole('button', { name: '템플릿 사용…', exact: true }).click()
  const create = page.getByRole('dialog', { name: '새 봇', exact: true })
  await create.getByRole('button', { name: '생성', exact: true }).click()
  await create.waitFor({ state: 'hidden', timeout: 60_000 })
  await templates.waitFor({ state: 'hidden', timeout: 60_000 })
}
async function say(name, text) {
  await botTitle(page.locator('[data-bot-zone]'), name).click()
  const chat = page
    .locator('[data-native-chat-root="true"]')
    .filter({ has: page.locator('[data-bot-home-banner]').getByText(name, { exact: true }) })
  await chat
    .locator('[data-bot-home-banner]')
    .getByText(name, { exact: true })
    .waitFor({ state: 'attached' })
  await chat.locator('[contenteditable=true]:visible').last().click()
  await page.keyboard.insertText(text)
  await page.keyboard.press('Enter')
}
const soulOf = (words) =>
  [join(homedir(), '.orca', 'bots'), join(orca.userData, 'bots')]
    .filter((homes) => existsSync(homes))
    .flatMap((homes) => readdirSync(homes).map((home) => join(homes, home, 'SOUL.md')))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, 'utf8'))
    .find((soul) => soul.includes(words))

async function bots(gitServer) {
  const clis = process.env.ORCA_CHECK_REAL_CLIS
  expect('The folder of the CLIs', clis && existsSync(clis), clis)
  const server = await startMockModelServer('ok', { key: KEY, script: answer })
  const docs = join(dirname(orca.cli), '..', 'docs')
  const removeExamples = writeExamples(docs, server.url)
  let source
  try {
    await orca.publish('leave', { 'docs/README.md': '# 안내\n', 'docs/휴가 신청.md': LEAVE })
    ;({ browser, page } = await openWindow(orca, {
      PATH: `${clis}${delimiter}${orca.env.PATH}`,
      ANTHROPIC_AUTH_TOKEN: KEY,
      LITELLM_API_KEY: KEY
    }))
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const back = page.getByRole('button', { name: '앱으로 돌아가기', exact: true })
    if (await back.isVisible().catch(() => false)) {
      await back.click()
      await back.waitFor({ state: 'hidden' })
    }
    ;({ source } = await rpc('gitSources.add', {
      url: `${gitServer.url}/team/leave.git`,
      ref: 'main',
      parts: { skills: false, mcp: false, wiki: true },
      docs: { folder: 'docs' }
    }))
    const found = await orca.search('휴가 신청')
    wikiRef = /^ *ref: (doc-[0-9a-f]{16})/m.exec(found)?.[1]
    expect('The document to read', wikiRef, found)

    for (const name of [DOCUMENTS, CODE]) {
      await fromTemplate(name)
      await movesTo('rest', name)
    }
    const soul = [soulOf('Document work template'), soulOf('Code analysis template')]
    expect(
      'What the templates told the bots',
      soul[0]?.includes('명시적으로 요청받지 않은 원본 덮어쓰기') &&
        soul[1]?.includes('코드 수정, 커밋, 푸시'),
      soul
    )
    await shot('made')
    pass('two bots made from the document and code templates are in the list with their own rules')

    await say(DOCUMENTS, '위키에서 휴가 신청 방법을 찾아 줘')
    await page.getByText(WIKI_ANSWER).last().waitFor({ timeout: 90_000 })
    const cited = page.getByRole('button', { name: '휴가 신청', exact: true }).last()
    await cited.click({ timeout: 90_000 })
    const panel = page.locator('[data-wiki-reader]')
    await panel.getByRole('heading', { level: 1, name: '휴가 신청', exact: true }).waitFor()
    await shot('wiki-panel')
    expect('The chat beside the panel', await cited.isVisible(), '')
    pass('a document an answer used opens in the panel beside the chat')

    await say(CODE, '배포일을 골라 줘')
    await movesTo('attention', CODE)
    await say(DOCUMENTS, '끝날 때까지 기다려 줘')
    await movesTo('working', DOCUMENTS)
    await inZone('attention', CODE).waitFor()
    await shot('areas')
    expect('Errors in the window', errors.length === 0, errors)
    pass('a bot that asks and a bot at work are each in their own area of the list')
  } catch (error) {
    // Before the bots are gone.
    await shot('failed').catch(() => undefined)
    throw error
  } finally {
    await server.close().catch(() => undefined)
    // The checks after this one count what is registered.
    for (const { id, name } of (await rpc('bots.list').catch(() => ({ bots: [] }))).bots) {
      if ([DOCUMENTS, CODE].includes(name)) {
        await rpc('bots.delete', { botId: id, deleteFolder: true }).catch((error) =>
          console.log(`NOTE ${name} was not removed: ${error.message}`)
        )
      }
    }
    if (source) {
      await rpc('gitSources.remove', { id: source.id }).catch((error) =>
        console.log(`NOTE leave git source was not removed: ${error.message}`)
      )
    }
    removeExamples()
  }
}

await runPhase(orca, { bots }, 'bots', async () => {
  if (process.exitCode && page) {
    console.error(
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    )
  }
  await browser?.close().catch(() => undefined)
})
