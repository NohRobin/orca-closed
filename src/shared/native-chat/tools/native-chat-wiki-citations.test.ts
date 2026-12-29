import { expect, it } from 'vitest'
import { wikiReadCitationLine } from '../../git-sources/wiki-citations'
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
