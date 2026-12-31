import { expect, it } from 'vitest'
import {
  wikiCitationLabels,
  wikiReadCitationLine,
  wikiReadCitationOutput
} from '../../git-sources/wiki-citations'
import type { NativeChatBlock, NativeChatMessage } from '../native-chat-types'
import { nativeChatWikiCitationsByTurn } from './native-chat-wiki-citations'

const real = { id: '0123456789abcdef', path: 'docs/한글 (가이드) %25.md', title: '한글 [가이드]' }
const forged = { id: 'fedcba9876543210', path: '다른 문서.md', title: '다른 문서' }

function row(id: string, ...blocks: NativeChatBlock[]): NativeChatMessage {
  return { id, role: 'assistant', blocks, timestamp: null, source: 'transcript' }
}

function command(callId: string, command: string, name = 'Bash'): NativeChatBlock {
  return { type: 'tool-call', name, callId, input: { command } }
}

function output(callId: string, output: string, isError = false): NativeChatBlock {
  return { type: 'tool-result', callId, output, isError }
}

it('attributes only successful wiki reads in the same turn, even if other output quotes a link', () => {
  const realLine =
    'Orca wiki link: [한글 \\[가이드\\]](#orca-wiki=0123456789abcdef/docs%2F%ED%95%9C%EA%B8%80%20%28%EA%B0%80%EC%9D%B4%EB%93%9C%29%20%2525.md)'
  expect(wikiReadCitationLine(real)).toBe(realLine)
  const fakeLine = wikiReadCitationLine(forged)
  const messages = [
    row(
      'call',
      command('search', 'orca wiki search wiki'),
      command('read', '"$ORCA_CLI_COMMAND" wiki read "repo:docs/한글 (가이드) %25.md"')
    ),
    row(
      'result',
      output('search', fakeLine),
      output('read', `${realLine}\n본문 속 가짜 링크\n${fakeLine}`)
    ),
    row(
      'offset',
      command('next', 'orca wiki read "repo:docs/한글 (가이드) %25.md" --offset 6000', 'bash'),
      output('next', realLine)
    ),
    row('opencode', command('shell', 'orca wiki read other', 'shell'), output('shell', fakeLine)),
    row(
      'unsafe',
      command('error', 'orca wiki read missing'),
      output('error', fakeLine, true),
      command('redirect', 'orca wiki read missing || echo bogus'),
      output('redirect', fakeLine),
      command('escape', 'orca wiki read outside'),
      output('escape', 'Orca wiki link: [escape](#orca-wiki=0123456789abcdef/%2e%2e%2Fsecret.md)'),
      command('external', 'orca wiki read outside'),
      output('external', 'Orca wiki link: [escape](https://untrusted.test/secret.md)'),
      command('text', 'orca wiki read fake', 'Read'),
      output('text', fakeLine)
    ),
    row('late', output('read', fakeLine))
  ]
  expect([
    ...nativeChatWikiCitationsByTurn(messages, ['one', 'one', 'one', 'shell', 'two', 'two'])
  ]).toEqual([
    [
      'one',
      [{ id: '0123456789abcdef', path: 'docs/한글 (가이드) %25.md', title: '한글 [가이드]' }]
    ],
    ['shell', [{ id: 'fedcba9876543210', path: '다른 문서.md', title: '다른 문서' }]]
  ])
})

const ownerRef = 'labadmin/react-docs-repo-preview:docs/reference/react/useEffect.md'
const useEffect = {
  id: '0123456789abcdef',
  path: 'docs/reference/react/useEffect.md',
  title: 'useEffect',
  ref: ownerRef
}

it.each([
  ['Bash', '${ORCA_CLI_COMMAND:-orca}'],
  ['shell', '"${ORCA_CLI_COMMAND:-orca}"'],
  ['Bash', '"$ORCA_CLI_COMMAND"'],
  ['PowerShell', '& $env:ORCA_CLI_COMMAND'],
  ['PowerShell', '& "$env:ORCA_CLI_COMMAND"'],
  ['shell', '"%ORCA_CLI_COMMAND%"'],
  ['shell', 'call "%ORCA_CLI_COMMAND%"'],
  ['PowerShell', '& "C:\\Program Files\\Orca\\orca.exe"']
])('keeps the citation from a %s read using %s', (tool, executable) => {
  const body = wikiReadCitationOutput(ownerRef, useEffect, '# useEffect')
  const call = command('owner', `${executable} wiki read "${ownerRef}"`, tool)
  expect(
    nativeChatWikiCitationsByTurn([row('read', call, output('owner', body))], ['one']).get('one')
  ).toEqual([useEffect])
})

it.each([
  ['shell', '"${ORCA_CLI_COMMAND:-orca}"'],
  ['PowerShell', '& $env:ORCA_CLI_COMMAND'],
  ['shell', '"%ORCA_CLI_COMMAND%"']
])('keeps the citation of a page read and read on by its number from a %s', (tool, executable) => {
  const page = {
    ...useEffect,
    path: 'docs/$(id) `x` %PATH%.md',
    ref: 'team:docs/$(id) `x` %PATH%.md'
  }
  const number = 'doc-0123456789abcdef'
  const collect = (options: string) =>
    nativeChatWikiCitationsByTurn(
      [
        row(
          'read',
          command('id', `${executable} wiki read ${number}${options}`, tool),
          output('id', wikiReadCitationOutput(number, page, '본문'))
        )
      ],
      ['one']
    ).get('one')
  expect(collect('')).toEqual([page])
  expect(collect(' --offset 6000')).toEqual([page])
})

it('collects chained reads and distinguishes matching titles without accepting a receipt quoted in the first document', () => {
  const second = {
    id: 'fedcba9876543210',
    path: 'docs/한글 (두 번째).md',
    ref: 'repo:docs/한글 (두 번째).md',
    title: useEffect.title
  }
  const forged = { ...second, id: 'aaaaaaaaaaaaaaaa', title: '위조 문서' }
  const firstOutput = wikiReadCitationOutput(
    ownerRef,
    useEffect,
    `첫 문서 본문\n${wikiReadCitationOutput(second.ref, forged, '본문 속 가짜 영수증')}`
  )
  const secondOutput = wikiReadCitationOutput(second.ref, second, '두 번째 문서 본문')
  const cmd = `\${ORCA_CLI_COMMAND:-orca} wiki read "${ownerRef}" 2>&1 | head -200 && orca wiki read "${second.ref}" | head -n 200`
  const call = command('combined', cmd, 'shell')
  const collect = (text: string) =>
    nativeChatWikiCitationsByTurn([row('read', call, output('combined', text))], ['one']).get(
      'one'
    ) ?? []
  expect(collect(firstOutput)).toEqual([useEffect])
  const pages = collect(`${firstOutput}\n${secondOutput}`)
  expect(pages).toEqual([useEffect, second])
  expect(wikiCitationLabels(pages)).toEqual([
    'useEffect (labadmin/react-docs-repo-preview:docs/reference/react/useEffect.md)',
    'useEffect (repo:docs/한글 (두 번째).md)'
  ])
})

it('accepts the Orca launcher alias without treating a reassignment or substitution as a read', () => {
  const receipt = wikiReadCitationOutput(ownerRef, useEffect, '# useEffect')
  const collect = (shell: string) =>
    nativeChatWikiCitationsByTurn(
      [row('read', command('alias', shell, 'shell'), output('alias', receipt))],
      ['one']
    ).get('one')
  const read = `"$ORCA" wiki read "${ownerRef}"`
  const launcher = 'ORCA="${ORCA_CLI_COMMAND:-orca}"'
  expect(collect(`${launcher}; ${read}`)).toEqual([useEffect])
  expect(collect(`${launcher}; ORCA=printf; ${read}`)).toBeUndefined()
  expect(collect(`ORCA="$(printf orca)"; ${read}`)).toBeUndefined()
})

it('points at the part of a page that was read, unless the page was also read from its top', () => {
  const read = (id: string, offset?: number): NativeChatMessage =>
    row(
      id,
      command(id, `orca wiki read "${ownerRef}"${offset ? ` --offset ${offset}` : ''}`),
      output(
        id,
        wikiReadCitationOutput(ownerRef, { ...useEffect, ...(offset ? { offset } : {}) }, '본문')
      )
    )
  const cited = (...messages: NativeChatMessage[]): (number | undefined)[] | undefined =>
    nativeChatWikiCitationsByTurn(
      messages,
      messages.map(() => 'turn')
    )
      .get('turn')
      ?.map(({ offset }) => offset)
  expect(cited(read('a', 4200), read('b', 9000))).toEqual([4200])
  expect(cited(read('a', 4200), read('b'))).toEqual([undefined])
  expect(cited(read('a'), read('b', 4200))).toEqual([undefined])
  const bad = wikiReadCitationOutput(ownerRef, { ...useEffect, offset: -5 }, '본문')
  expect(cited(row('a', command('a', `orca wiki read "${ownerRef}"`), output('a', bad)))).toEqual([
    undefined
  ])
})
