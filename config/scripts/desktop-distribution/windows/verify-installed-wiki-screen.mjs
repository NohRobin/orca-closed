// Works the wiki page and the repository settings of an installed Orca as a person would, through its
// hidden window, on the user data verify-installed-wiki-search.mjs leaves. Phases, in order:
//   screen    the new build: registers a repository's documents, then lists, reads and searches them
//   bundle    the new build: the React documents archive in ORCA_CHECK_DOCS_BUNDLE, by its own guide
//   big       the new build: documents past the limits, what is kept and what it says is missing
//   rollback  the release before: what it makes of the documents it doesn't know
//   again     the new build: the documents can be registered again
// Usage: node verify-installed-wiki-screen.mjs <phase> <work folder> <user data> <orca cli> <app> [app arguments...]
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import {
  expect,
  installedOrca,
  listen,
  openWindow as openHiddenWindow,
  pass,
  run,
  runPhase,
  startModelServer,
  until,
  windows
} from './installed-orca-session.mjs'

const [phase, ...where] = process.argv.slice(2)
const orca = installedOrca(where)
const { folder, rpc } = orca
const shots = join(folder, 'screens')
mkdirSync(shots, { recursive: true })

const wikis = async () => (await rpc('gitSources.wiki.list')).wikis
const sources = async () => (await rpc('gitSources.list')).sources
const docsSource = async (name) =>
  (await sources()).find((one) => one.name === `team/${name}` && one.docs)

let browser
let page
async function openWindow() {
  ;({ browser, page } = await openHiddenWindow(orca))
}
async function shot(name) {
  await page.screenshot({ path: join(shots, `${name}.png`) })
}

async function openRepositorySettings() {
  await page.getByRole('button', { name: '설정', exact: true }).first().click()
  await page.getByRole('menuitem', { name: /^설정/ }).click()
  await page.getByText('스킬 및 MCP', { exact: true }).first().click()
  await page.getByRole('button', { name: '저장소 추가', exact: true }).waitFor()
}
async function fillDocuments({ url, branch, folder: documents }) {
  const dialog = page.getByRole('dialog', { name: '사내 저장소 추가' })
  if (!(await dialog.isVisible())) {
    await page.getByRole('button', { name: '저장소 추가', exact: true }).click()
  }
  await dialog.getByLabel('저장소 주소').fill(url)
  await dialog.getByLabel('저장소 문서(코드와 함께 있는 .md 파일)').click()
  await dialog.getByLabel('브랜치 또는 태그(선택)').fill(branch)
  await dialog.getByLabel('문서 폴더(선택)').fill(documents)
  await shot(`add-${documents.replaceAll('\\', '')}`)
  await dialog.getByRole('button', { name: '저장소 추가', exact: true }).click()
  return dialog
}
const openWiki = () => page.getByRole('button', { name: '위키', exact: true }).first().click()
const article = () => page.locator('article.markdown-body')
const title = (text) => article().getByRole('heading', { level: 1, name: text, exact: true })
const row = (key) => page.locator(`[data-wiki-row=${JSON.stringify(key)}]`)

/** Whether rows fill what is in view: they follow a scroll later, on a slow computer much later. */
function rowsDrawn(tree) {
  const rows = [...tree.querySelectorAll('[data-wiki-row]')]
  if (rows.length === 0) {
    return false
  }
  const view = tree.getBoundingClientRect()
  let filled = view.top
  for (const one of rows) {
    const { top, bottom } = one.getBoundingClientRect()
    if (top <= filled + 16) {
      filled = Math.max(filled, bottom)
    }
  }
  const last = tree.firstElementChild.getBoundingClientRect().bottom
  return filled >= Math.min(view.bottom, last) - 16
}
/** Finds a row the way the list shows it: only those near the screen exist. */
async function shownRow(key) {
  const tree = page.getByRole('tree', { name: '위키 문서' })
  await until(`the row ${key}`, 60, async () => {
    for (let top = 0, over = false; !over; top += 300) {
      if ((await row(key).count()) > 0) {
        return true
      }
      over = await tree.evaluate((element, y) => {
        element.scrollTop = y
        return y > element.scrollHeight
      }, top)
      await until('the rows in view', 20, () => tree.evaluate(rowsDrawn))
    }
  })
  return row(key)
}
async function openPage(id, path, inFolder) {
  const parts = path.slice(inFolder ? inFolder.length + 1 : 0).split('/')
  const names = [...parts.slice(0, -1), parts.at(-1).replace(/\.md$/, '')]
  if (inFolder && names.length > 1 && names.at(-1) === 'README') {
    names.pop()
  }
  // The list draws folders closed, then opens those of the first page; a click in between closes them.
  await article().waitFor()
  // A single wiki has no row of its own.
  for (let depth = (await wikis()).length > 1 ? 0 : 1; depth < names.length; depth += 1) {
    const at = await shownRow(`${id}:${names.slice(0, depth).join('/')}`)
    if ((await at.getAttribute('aria-expanded')) === 'false') {
      await at.locator('span').first().click()
    }
  }
  const key = `${id}:${names.join('/')}`
  await (await shownRow(key)).click()
  await until(
    `${path} to open`,
    20,
    async () => (await row(key).getAttribute('aria-current')) !== null
  )
  await article().waitFor()
}
/** Scrolls each picture of the open page into view; how many were drawn, and what stands for the rest. */
async function drawnPictures() {
  const pictures = article().locator('img')
  const count = await pictures.count()
  const missing = await article().locator('span:has(> svg.lucide-image)').allInnerTexts()
  for (let index = 0; index < count; index += 1) {
    const picture = pictures.nth(index)
    await picture.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await until(
      `picture ${index + 1} of ${await article().locator('h1').first().innerText()}`,
      20,
      () =>
        picture.evaluate(
          (element) =>
            /^blob:|;base64,/.test(element.src) && element.complete && element.naturalWidth > 0
        )
    )
  }
  return { count, missing }
}

function photo(width, height) {
  const chunk = (type, body) => {
    const named = Buffer.concat([Buffer.from(type), body])
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(body.length)
    sum.writeUInt32BE(crc32(named))
    return Buffer.concat([length, named, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const rows = Array.from({ length: height }, () => [Buffer.alloc(1), randomBytes(width * 3)])
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows.flat()), { level: 0 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}
const drawing = (outside) => `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="90" onload="fetch('${outside}/onload')">
<style>@import url(${outside}/style.css);</style><script>fetch('${outside}/script')</script>
<image href="${outside}/inner.png" width="9" height="9"/><circle cx="45" cy="45" r="30" fill="green"/>
<text x="90" y="50">구성도</text></svg>`
const DEPLOY = [
  '# 배포 안내',
  '',
  '## 준비',
  '점검표를 확인한다.',
  '',
  '## 일정',
  '매주 목요일에 배포한다.',
  ''
]

async function screen(gitServer) {
  const outsideHits = []
  const outside = createServer((request, response) => {
    outsideHits.push(request.url)
    response.end()
  })
  const outsideUrl = `http://127.0.0.1:${await listen(outside)}`
  await orca.publish('guide', {
    'README.md': '# 기본 브랜치\n',
    'docs/README.md': '# 기본 브랜치 문서\n'
  })
  const guide = {
    'docs/README.md': `# 안내서\n\n[운영 폴더](운영/) [배포](운영/배포%20안내.md#일정) [코드](../src/main.ts)\n
![구성도](그림/구성도.svg)\n\n![화면](그림/화면.png)\n\n![큰 화면](<그림/큰 화면.png>)\n
![바깥 그림](${outsideUrl}/outside.png)\n\n<img src="${outsideUrl}/html.png">\n`,
    'docs/운영/README.md': '# 운영 문서\n폴더를 누르면 나온다.\n',
    'docs/운영/배포 안내.md': DEPLOY.join('\r\n'),
    'docs/그림/구성도.svg': drawing(outsideUrl),
    'docs/그림/화면.png': photo(200, 100),
    'docs/그림/큰 화면.png': photo(1200, 1000),
    'src/main.ts': 'export {}\n'
  }
  await orca.publish('guide', guide, 'release/1.0')
  const model = await startModelServer(orca.state().modelPort)

  await openWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await openWiki()
  await title('개요').or(page.getByText('왼쪽에서 읽을 문서를 고르세요.')).first().waitFor()
  await page.getByRole('treeitem', { name: '신청' }).click()
  await title('신청').waitFor()
  await shot('wiki')
  pass('the wiki registered in the release before opens in the wiki page')

  const url = `${gitServer.url}/team/guide.git`
  await openRepositorySettings()
  const dialog = await fillDocuments({ url, branch: 'release/1.0', folder: '없는폴더' })
  const refused = await dialog.getByRole('alert').innerText()
  // As people on Windows type a folder.
  await fillDocuments({ url, branch: 'release/1.0', folder: 'docs\\' })
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText(/^저장소 문서 3개 · 마지막 새로고침/).waitFor()
  await page.getByText(/· release\/1\.0 · docs$/).waitFor()
  await shot('settings')
  pass(`a branch and a folder register in the settings; a wrong folder says: ${refused}`)

  const { id } = await docsSource('guide')
  await openWiki()
  await openPage(id, 'docs/README.md', 'docs')
  await title('안내서').waitFor()
  const pictures = await drawnPictures()
  expect(
    'The pictures',
    pictures.count === 3 && /바깥 그림/.test(pictures.missing.join()),
    pictures
  )
  await shot('documents')
  await article().getByRole('button', { name: '운영 폴더' }).click()
  await title('운영 문서').waitFor()
  await page.getByRole('button', { name: '이전 문서' }).click()
  await title('안내서').waitFor()
  await article().getByRole('button', { name: '배포' }).click()
  await title('배포 안내').waitFor()
  const focused = await page.evaluate(() => globalThis.document.activeElement?.textContent)
  const { text } = await rpc('gitSources.wiki.page', { id, path: 'docs/운영/배포 안내.md' })
  expect('The linked part', focused === '일정', focused)
  expect('A page with Windows line ends', text === DEPLOY.join('\n'), text)
  await shot('korean-name')
  pass('pictures, a drawing, a folder link, a Korean name with a space, and Windows line ends')

  const search = page.getByRole('textbox', { name: '위키 검색' })
  await search.fill('배포는 언제 하나요?')
  await page.getByText('뜻 검색 · 가까운 순').waitFor()
  await page.getByRole('list', { name: '문서 본문' }).getByText('배포 안내').first().click()
  await title('배포 안내').waitFor()
  await search.fill('휴가 신청은 언제까지 하나요?')
  const best = page.getByRole('list', { name: '문서 본문' }).locator('[data-wiki-result]').first()
  await until('the page about leave to come first', 20, async () =>
    /연차/.test(await best.innerText())
  )
  await shot('search')
  await model.close()
  await search.fill('목요일 배포')
  await page.getByText('키워드 검색 · 모델 서버 응답 없음').waitFor()
  pass('search by meaning and by keywords in the wiki page')

  await orca.publish(
    'guide',
    { 'docs/운영/배포 안내.md': DEPLOY.join('\r\n').replace('목요일', '금요일') },
    'release/1.0'
  )
  await page.getByRole('button', { name: '검색어 지우기' }).click()
  await page.getByRole('button', { name: '위키 새로고침' }).click()
  await article().getByText('매주 금요일에 배포한다.').waitFor()
  expect('Something was asked of an outside address', outsideHits.length === 0, outsideHits)
  expect('Errors in the window', errors.length === 0, errors)
  outside.close()
  pass('a refresh shows the change, and no picture or script asked an outside address')
}

/** The guide's commands as it prints them, run where the archive lies. */
async function shell(name, lines, cwd) {
  if (!windows) {
    return run('/bin/sh', ['-ec', lines.join('\n')], { cwd })
  }
  const script = join(folder, `${name}.ps1`)
  const checked = lines.map((line) => `${line}\nif (-not $?) { throw "failed: ${name}" }`)
  // Windows PowerShell reads a script without this mark in the system's code page.
  writeFileSync(script, `\uFEFF${checked.join('\n')}\n`)
  return run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
    cwd,
    // The newer PowerShell that runs this check points at its own modules, which 5.1 cannot load.
    env: { ...process.env, PSModulePath: undefined },
    timeoutMs: 180_000
  })
}

async function bundle(gitServer) {
  const at = join(folder, 'bundle')
  const zip = 'react-docs-ko-md.zip'
  cpSync(process.env.ORCA_CHECK_DOCS_BUNDLE, at, { recursive: true })
  const sum = readFileSync(join(at, `${zip}.sha256`), 'utf8').split(/\s/)[0]
  const out = windows ? 'C:\\work\\react-docs-ko' : join(folder, 'react-docs-ko')
  if (windows) {
    const hash = await shell('hash', [`(Get-FileHash .\\${zip} -Algorithm SHA256).Hash`], at)
    expect('The checksum', hash.trim().toLowerCase() === sum, hash)
    await shell('expand', [`Expand-Archive .\\${zip} -DestinationPath ${out}`], at)
  } else {
    const hash = createHash('sha256')
      .update(readFileSync(join(at, zip)))
      .digest('hex')
    expect('The checksum', hash === sum, hash)
    await run('bsdtar', ['-xf', join(at, zip), '-C', (mkdirSync(out), out)])
  }
  const names = readdirSync(out).map((name) => name.normalize('NFC'))
  expect(
    'The files',
    names.toSorted().join() === 'LICENSE-DOCS.md,README.md,docs,가져오기.md',
    names
  )
  const guide = readFileSync(
    join(
      out,
      readdirSync(out).find((name) => name.normalize('NFC').startsWith('가'))
    ),
    'utf8'
  )
  const commands = [...guide.matchAll(/```powershell\r?\n([\s\S]*?)```/g)].map((one) =>
    one[1].trim().split(/\r?\n/)
  )
  expect(
    'The guide unpacks another way',
    commands[1]?.[0].includes(`Expand-Archive .\\${zip}`),
    commands
  )

  const url = `${gitServer.url}/team/react-docs-ko.git`
  await run('git', ['init', '--quiet', '--bare', orca.servedAt('react-docs-ko')])
  await run('git', ['-C', orca.servedAt('react-docs-ko'), 'config', 'http.receivepack', 'true'])
  const upload = commands
    .find((lines) => lines[0] === 'git init')
    .map((line) =>
      line
        .replace(/"http:\/\/<.*\.git"/, `"${url}"`)
        .replace('<이름>', '시험')
        .replace(/<[^>]*메일>/, 'test@example.invalid')
    )
  expect('A place in the commands was left as it is', !/<|>/.test(upload.join()), upload)
  if (windows) {
    // The guide's own setting for a server without HTTPS; the login is what a person would type.
    const { host } = new URL(url)
    const allow = commands.find((lines) => /allowUnsafeRemotes/.test(lines[0]))[0]
    await shell('allow', [allow.replace(/http:\/\/<[^>]*>/, `http://${host}`)], out)
    await run('git', ['config', '--global', 'credential.credentialStore', 'dpapi'])
    const login = `protocol=http\nhost=${host}\nusername=robot\npassword=check-pass\n\n`
    await run('git', ['credential', 'approve'], { input: login })
    gitServer.credential = 'robot:check-pass'
  }
  await shell('upload', upload, out)
  pass('the archive unpacks and goes to the Git server by the commands of its guide')

  await openWindow()
  await openRepositorySettings()
  await fillDocuments({ url, branch: 'main', folder: 'docs' })
  await page.getByText(/^저장소 문서 232개 · 마지막 새로고침/).waitFor({ timeout: 120_000 })
  await shot('bundle-settings')
  const { id, wiki } = await docsSource('react-docs-ko')
  expect('Something was left out', !wiki.leftOut && !wiki.error, wiki)
  const { pages } = (await wikis()).find((one) => one.id === id)
  const saved = new Set()
  const withPictures = []
  for (const { path } of pages) {
    const { images = [] } = await rpc('gitSources.wiki.page', { id, path })
    images.forEach((image) => saved.add(image.path))
    if (images.length > 0) {
      withPictures.push(path)
    }
  }
  expect('The pages and pictures', pages.length === 232 && saved.size === 131, [
    pages.length,
    saved.size
  ])
  await openWiki()
  let drawn = 0
  const missing = []
  for (const path of withPictures) {
    await openPage(id, path, 'docs')
    const found = await drawnPictures()
    drawn += found.count
    missing.push(...found.missing)
  }
  await openPage(id, 'docs/learn/synchronizing-with-effects.md', 'docs')
  await title('Effect로 동기화하기').waitFor()
  await shot('bundle-page')
  expect('Pictures without a file', missing.length === 0, missing)
  pass(`232 pages and 131 pictures; ${withPictures.length} pages drew ${drawn} pictures`)
}

/** More documents than Orca takes: 2,100 in a folder, and one over 1 MB beside the first page. */
async function big(gitServer) {
  const url = `${gitServer.url}/team/big.git`
  const many = Array.from({ length: 2_100 }, (_, index) => [
    `docs/자료/문서 ${String(index + 1).padStart(4, '0')}.md`,
    `# 문서 ${index + 1}\n\n큰위키 예제 ${index + 1}번입니다.\n`
  ])
  await orca.publish('big', {
    'docs/README.md': '# 큰 안내서\n\n처음 내용\n',
    'docs/너무 큰 문서.md': `# 너무 큰 문서\n\n${'가나다라 '.repeat(90_000)}\n`,
    ...Object.fromEntries(many)
  })
  await openWindow()
  const { source } = await rpc('gitSources.add', {
    url,
    ref: 'main',
    parts: { skills: false, mcp: false, wiki: true },
    docs: { folder: 'docs' }
  })
  const kept = ({ wiki }) =>
    expect(
      'What was kept of the big documents',
      wiki.pageCount === 2_000 && wiki.leftOut?.pages === 102 && wiki.leftOut.oversizedPages === 1,
      wiki
    )
  kept(source)

  await openRepositorySettings()
  await page.getByText('제한을 넘어 빠진 항목: 문서 102개, 이미지 0개').click()
  await page.getByText(/^1MB를 넘는 문서 1개, 전체 한도를 넘은 문서 101개가 빠졌습니다/).waitFor()
  await shot('big-settings')
  await openWiki()
  const note = page.getByText(/제한을 넘어 받지 못한 문서가 102개 있습니다/)
  await note.waitFor()
  await openPage(source.id, 'docs/README.md', 'docs')
  await title('큰 안내서').waitFor()
  await page.getByRole('textbox', { name: '위키 검색' }).fill('큰위키 예제')
  await page.getByText(/이 문서들은 검색되지 않습니다/).waitFor()
  await shot('big-search')
  await page.getByRole('button', { name: '검색어 지우기' }).click()
  const found = await orca.search('큰위키 예제 1999번')
  expect(
    'The command said nothing of the missing documents',
    /빠진 문서: .*문서 102개는 받지 못해/.test(found),
    found
  )

  await orca.publish('big', { 'docs/README.md': '# 큰 안내서\n\n바뀐 내용\n' })
  await page.getByRole('button', { name: '위키 새로고침' }).click()
  await article().getByText('바뀐 내용').waitFor({ timeout: 60_000 })
  kept((await sources()).find(({ id }) => id === source.id))
  await note.waitFor()
  await rpc('gitSources.remove', { id: source.id })
  pass('2,102 documents: 2,000 kept over a refresh, and the rest named in every place')
}

async function rollback() {
  await orca.start()
  const known = await sources()
  for (const one of known) {
    console.log(
      `NOTE ${one.name}: ${one.wiki.pageCount} pages, ${JSON.stringify(one.wiki.error ?? null)}`
    )
  }
  expect(
    'The wiki was lost',
    known.some((one) => one.id === orca.state().id),
    known
  )
  expect(
    'Repositories were lost',
    known.length === (process.env.ORCA_CHECK_DOCS_BUNDLE ? 3 : 2),
    known
  )
  for (const { id, name } of known.filter((one) => one.id !== orca.state().id)) {
    const after = await rpc('gitSources.refresh', { id }).catch((error) => ({
      source: error.message
    }))
    console.log(`NOTE refreshed ${name}: ${JSON.stringify(after.source.wiki ?? after.source)}`)
  }
  pass('the release before opens with the documents still registered, and keeps the wiki')
}

async function again(gitServer) {
  await openWindow()
  await openRepositorySettings()
  await shot('again')
  const stale = (await sources()).filter((one) => one.id !== orca.state().id)
  for (const one of stale) {
    console.log(
      `NOTE ${one.name}: ${JSON.stringify([one.docs, one.wiki.pageCount, one.wiki.error])}`
    )
    await rpc('gitSources.remove', { id: one.id })
  }
  const { source } = await rpc('gitSources.add', {
    url: `${gitServer.url}/team/guide.git`,
    ref: 'release/1.0',
    parts: { skills: false, mcp: false, wiki: true },
    docs: { folder: 'docs' }
  })
  await openWiki()
  await openPage(source.id, 'docs/운영/README.md', 'docs')
  await title('운영 문서').waitFor()
  pass('after going back and forth, the documents register again')
}

await runPhase(orca, { screen, bundle, big, rollback, again }, phase, async () => {
  if (process.exitCode && page) {
    await shot(`failed-${phase}`).catch(() => undefined)
    console.error(
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    )
  }
  await browser?.close().catch(() => undefined)
})
