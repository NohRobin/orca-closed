// Turns the direct browser connection lab on and off in an installed Orca, as a person does in the
// settings of its hidden window, and works a page of this computer through it as an agent does.
// Usage: node verify-installed-browser-lab.mjs <work folder> <user data> <orca cli> <app> [app arguments...]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import {
  expect,
  installedOrca,
  listen,
  openWindow,
  pass,
  run,
  runPhase,
  until
} from './installed-orca-session.mjs'

const orca = installedOrca(process.argv.slice(2))
const shots = join(orca.folder, 'screens')
// A space, as in most Windows user folders.
const project = join(orca.folder, 'lab project')
mkdirSync(shots, { recursive: true })
mkdirSync(project, { recursive: true })
// Chromium takes it to this computer, so it answers, but it is not an address the lab allows.
const OUTSIDE = 'outside.localhost'
const LOCAL_ONLY = /이 컴퓨터의 개발 서버/

const PAGE = `<!doctype html><meta charset="utf-8"><title>Lab check</title>
<label>Item <input id="item"></label> <button id="add">Add item</button>
<label>Password <input id="secret" type="password" value="typed-secret-41"></label>
<label>Upload <input id="file" type="file"></label> <button id="pick" onclick="file.click()">Pick a file</button>
<button id="out" onclick="location.href=outside+'/next'">Leave</button>
<button id="redirect" onclick="location.href='/redirect'">Redirect</button>
<button id="popup" onclick="window.open(outside+'/popup')">Popup</button>
<button id="ask" onclick="done.textContent = 'asked ' + confirm('Go on?')">Ask</button>
<p id="done"></p><button id="jar"></button>
<script>
  const outside = 'http://${OUTSIDE}:' + location.port
  jar.textContent = 'cookies:' + document.cookie
  let closed = 0
  file.oncancel = () => { closed++ }
  add.onclick = () => { done.textContent = 'added ' + item.value }
</script>`

let browser
let page
const outsideRequests = []
const calls = { udp: 0, tcp: 0 }
const packets = createSocket('udp4', () => calls.udp++)
const relay = createTcpServer((socket) => {
  calls.tcp++
  socket.on('error', () => {}).destroy()
})
const site = createServer((request, response) => {
  const outside = `http://${OUTSIDE}:${request.socket.localPort}`
  if (request.headers.host.startsWith(OUTSIDE)) {
    outsideRequests.push(request.url)
  }
  if (request.url === '/redirect') {
    response.writeHead(302, { location: `${outside}/redirected` }).end()
    return
  }
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    ...(request.url === '/regular' ? { 'set-cookie': 'usual=signed-in; Path=/' } : {})
  })
  response.end(
    request.url === '/framed'
      ? `<title>Framed</title><button>Around</button><iframe src="${outside}/frame"></iframe>`
      : PAGE
  )
})

async function cli(...args) {
  return JSON.parse(await run(orca.cli, [...args, '--json'], { env: orca.env, cwd: project }))
    .result
}
async function refused(what, reason, ...args) {
  const { code, stdout, stderr } = await runProcess({
    program: orca.cli,
    args: [...args, '--json'],
    env: orca.env,
    cwd: project,
    timeoutMs: 60_000
  })
  expect(what, code !== 0 && reason.test(stdout + stderr), stdout + stderr)
}
const lab = (tab, action, ...args) => cli('tab', 'cdp', '--page', tab, '--action', action, ...args)
const read = async (tab, expression) =>
  (await cli('eval', '--page', tab, '--expression', expression)).result
const open = async (url, ...args) => {
  const { browserPageId } = await cli(
    'tab',
    'create',
    '--worktree',
    `path:${project}`,
    '--url',
    url,
    ...args
  )
  await cli('wait', '--page', browserPageId, '--load', 'load').catch(() => undefined)
  return browserPageId
}
const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`), animations: 'disabled' })
const ref = (snapshot, name) =>
  `@${new RegExp(`"${name}"[^\\n]*?ref=(e\\d+)`).exec(snapshot.snapshot)?.[1]}`

const toggle = () => page.getByRole('switch', { name: '브라우저 직접 연결 (실험실)' })
async function turn(on) {
  await toggle().click()
  await until(`the lab to turn ${on ? 'on' : 'off'}`, 20, async () => {
    return (await toggle().getAttribute('aria-checked')) === String(on) && toggle().isEnabled()
  })
}
/** Video calls send their own packets, which no request check sees; this goes to the network address. */
async function callOutside(tab) {
  const address = Object.values(networkInterfaces())
    .flat()
    .find(({ family, internal }) => family === 'IPv4' && !internal)
  const at = (port) => `${address.address}:${port}`
  const iceServers = [
    { urls: `stun:${at(packets.address().port)}` },
    { urls: `turn:${at(relay.address().port)}?transport=tcp`, username: 'a', credential: 'b' }
  ]
  Object.assign(calls, { udp: 0, tcp: 0 })
  await read(
    tab,
    `(async () => {
      const call = new RTCPeerConnection({ iceServers: ${JSON.stringify(iceServers)} })
      call.createDataChannel('check')
      await call.setLocalDescription(await call.createOffer())
      await new Promise((done) => setTimeout(done, 3000))
      call.close()
    })()`
  )
  return { ...calls }
}
const guide = () =>
  run(orca.cli, ['skills', 'get', 'orca-cli', '--reference', 'browser-quick'], { env: orca.env })

async function check() {
  const port = await listen(site)
  await new Promise((done) => packets.bind(0, '0.0.0.0', done))
  await new Promise((done) => relay.listen(0, '0.0.0.0', done))
  const url = `http://127.0.0.1:${port}`
  ;({ browser, page } = await openWindow(orca))
  await cli('repo', 'add', '--path', project, '--kind', 'folder')
  const usual = await open(`${url}/regular`)
  await refused(
    'A lab command while it is off',
    /꺼져 있습니다/,
    'tab',
    'cdp',
    '--page',
    usual,
    '--action',
    'snapshot'
  )
  expect('The guide while it is off', !(await guide()).includes('tab cdp'), '')

  await page.getByRole('button', { name: '설정', exact: true }).first().click()
  await page.getByRole('menuitem', { name: /^설정/ }).click()
  await page.getByPlaceholder('설정 검색').fill('직접 연결')
  await page.getByText('일반 › 실험적', { exact: true }).click()
  await toggle().waitFor()
  expect('The first state', (await toggle().getAttribute('aria-checked')) === 'false', '')
  await toggle().scrollIntoViewIfNeeded()
  await shot('lab-off')
  await toggle().evaluate((element) => element.click())
  expect(
    'A click made by a script',
    (await cli('tab', 'cdp', '--action', 'status')).enabled === false,
    ''
  )
  await turn(true)
  await shot('lab-on')
  const { profileId } = await cli('tab', 'cdp', '--action', 'status')
  expect('The guide while it is on', (await guide()).includes('tab cdp'), '')
  await refused(
    'A usual tab',
    /평소 프로필의 탭/,
    'tab',
    'cdp',
    '--page',
    usual,
    '--action',
    'snapshot'
  )
  pass('off by default, only a click in the settings turns it on, and usual tabs are refused')

  const tab = await open(url, '--profile', profileId)
  await refused(
    'An action before a snapshot',
    /snapshot부터/,
    'tab',
    'cdp',
    '--page',
    tab,
    '--action',
    'press',
    '--key',
    'Tab'
  )
  const snapshot = await lab(tab, 'snapshot')
  expect('A cookie of the usual profile', snapshot.snapshot.includes('cookies:"'), snapshot)
  expect('The connection address', !JSON.stringify(snapshot).includes('ws://'), snapshot)
  expect('A typed password', !JSON.stringify(snapshot).includes('typed-secret-41'), snapshot)
  await lab(tab, 'fill', '--element', ref(snapshot, 'Item'), '--value', '한글 값 1')
  await lab(tab, 'click', '--element', ref(snapshot, 'Add item'))
  expect(
    'The page after the actions',
    (await read(tab, 'done.textContent')) === 'added 한글 값 1',
    await read(tab, 'done.textContent')
  )
  // Orca closing a picker is told to the page; one shown to the person would not be.
  const closesPicker = async (what) => {
    const before = Number(await read(tab, 'closed'))
    await lab(tab, 'click', '--element', ref(snapshot, 'Pick a file'))
    await until(`${what} to close its file picker`, 10, async () => {
      return Number(await read(tab, 'closed')) === before + 1
    })
    expect('A chosen file', Number(await read(tab, 'file.files.length')) === 0, '')
  }
  await closesPicker('a lab click')
  await cli('click', '--page', tab, '--selector', '#add')
  await closesPicker('a lab click after a usual click')
  await refused(
    'A usual click that opens a file picker',
    /browser_file_chooser_opened/,
    'click',
    '--page',
    tab,
    '--selector',
    '#pick'
  )
  await closesPicker('a lab click after a usual click that opened a picker')
  const upload = join(project, 'upload.txt')
  writeFileSync(upload, 'check')
  await cli('upload', '--page', tab, '--element', '#pick', '--files', upload)
  expect('An uploaded file', Number(await read(tab, 'file.files.length')) === 1, '')
  await read(tab, "file.value = ''")
  await closesPicker('a lab click after an upload')
  pass('a lab tab never shows the file picker, also between usual clicks and an upload')
  await lab(tab, 'click', '--element', ref(snapshot, 'Ask'))
  await refused(
    'An action while a dialog is open',
    /dialog/,
    'tab',
    'cdp',
    '--page',
    tab,
    '--action',
    'press',
    '--key',
    'Tab'
  )
  await cli('dialog', 'dismiss', '--page', tab)
  expect('The answered dialog', (await read(tab, 'done.textContent')) === 'asked false', '')
  const blocked = await callOutside(tab)
  expect('Video calls of a lab tab', blocked.udp + blocked.tcp === 0, blocked)
  const usualCalls = await callOutside(usual)
  expect('Video calls of a usual tab', usualCalls.udp > 0 && usualCalls.tcp > 0, usualCalls)
  pass('a lab tab is read, filled and clicked, without cookies of the usual profile')

  await refused('Deleting the lab profile', /./, 'tab', 'profile', 'delete', '--profile', profileId)
  await lab(tab, 'click', '--element', ref(snapshot, 'Popup'))
  await lab(tab, 'click', '--element', ref(snapshot, 'Leave'))
  await lab(tab, 'click', '--element', ref(snapshot, 'Redirect')).catch(() => undefined)
  const framed = await open(`${url}/framed`, '--profile', profileId)
  await lab(framed, 'snapshot')
  const outside = await open(`http://${OUTSIDE}:${port}/typed`, '--profile', profileId)
  await refused(
    'A page outside this computer',
    LOCAL_ONLY,
    'tab',
    'cdp',
    '--page',
    outside,
    '--action',
    'snapshot'
  )
  expect('Requests outside this computer', outsideRequests.length === 0, outsideRequests)
  for (const path of ['redirect', 'framed']) {
    await open(`${url}/${path}`)
  }
  const reached = await until(
    'a usual tab to reach the same address',
    20,
    () => outsideRequests.includes('/redirected') && outsideRequests.includes('/frame')
  )
  expect('A usual tab at the same address', reached, outsideRequests)
  pass(
    'addresses outside this computer are not reached by a link, redirect, new window, frame or typing'
  )

  await cli('tab', 'close', '--page', framed)
  await refused(
    'A closed tab',
    /실험실 프로필로 연 탭/,
    'tab',
    'cdp',
    '--page',
    framed,
    '--action',
    'snapshot'
  )
  const again = await open(url, '--profile', profileId)
  await lab(again, 'snapshot')
  await turn(false)
  await shot('lab-off-again')
  await refused(
    'A lab tab after turning it off',
    /꺼져 있습니다/,
    'tab',
    'cdp',
    '--page',
    again,
    '--action',
    'press',
    '--key',
    'Tab'
  )
  await turn(true)
  const fresh = await cli('tab', 'cdp', '--action', 'status')
  expect('A new profile each time', fresh.profileId !== profileId, fresh)
  await refused(
    'A tab of the earlier lab',
    /실험실 프로필로 연 탭/,
    'tab',
    'cdp',
    '--page',
    again,
    '--action',
    'snapshot'
  )
  pass('closing a tab or turning the lab off disconnects at once, and nothing of it comes back')

  const logs = join(orca.userData, 'logs')
  const leaked = readdirSync(logs, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => /ws:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}/.test(readFileSync(file, 'utf8')))
  expect('Logs holding a connection address', leaked.length === 0, leaked)
  pass('no connection address is in the logs')
}

await runPhase(orca, { check }, 'check', async () => {
  if (process.exitCode && page) {
    await shot('failed').catch(() => undefined)
    writeFileSync(
      join(shots, 'failed.txt'),
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    )
  }
  await browser?.close().catch(() => undefined)
  site.closeAllConnections()
  site.close()
  packets.close()
  relay.close()
})
