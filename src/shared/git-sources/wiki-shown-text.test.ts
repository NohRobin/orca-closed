import { expect, it } from 'vitest'
import { wikiPageHeading, wikiShownText } from './wiki-shown-text'

const lines = (text: string): string[] => text.split('\n').map((line) => line.trimEnd())

it('hides comments and heading addresses without moving anything', () => {
  const source = [
    '<!-- 머리말',
    'title: x',
    '-->',
    '# `useEffectEvent` {#top}',
    '## 레퍼런스 {#reference} ##',
    '밑줄 제목 {#under}',
    '---',
    '본문의 {#reference} 와 `<!-- 코드 -->` <!-- 숨김 -->끝',
    '<a id="mark"></a>**글** `<a id="code"></a>` <a href="b.md">링크</a>',
    '## {#only} 앞에 있으면 둔다',
    '### 옛 표기 {/*old-id*/}',
    '```md',
    '## 예시 {#example}',
    '<!-- 예시 -->',
    '```',
    '닫히지 않은 <!-- 글'
  ].join('\n')
  const shown = wikiShownText(source)
  expect(lines(shown)).toEqual([
    '',
    '',
    '',
    '# `useEffectEvent`',
    '## 레퍼런스',
    '밑줄 제목',
    '---',
    `본문의 {#reference} 와 \`<!-- 코드 -->\` ${' '.repeat(11)}끝`,
    `${' '.repeat(17)}**글** \`<a id="code"></a>\` <a href="b.md">링크</a>`,
    '## {#only} 앞에 있으면 둔다',
    '### 옛 표기',
    '```md',
    '## 예시 {#example}',
    '<!-- 예시 -->',
    '```',
    '닫히지 않은 <!-- 글'
  ])
  expect(shown).toHaveLength(source.length)
  expect(shown.indexOf('끝')).toBe(source.indexOf('끝'))
})

it.each([
  ['# [`use`](a.md) _훅_ {#use}\n본문', '`use` 훅'.replaceAll('`', '')],
  ['---\ntitle: "머리말 제목"\n---\n본문', '머리말 제목'],
  ['---\ntitle: 머리말\n---\n\n# 본문 제목', '본문 제목'],
  ['<p align="center"><img src="logo.png"></p>\n\n# snake_case', 'snake_case'],
  ['본문 먼저\n\n# 나중 제목', null],
  ['---\n그냥 줄\n---\n', null]
])('reads what a page calls itself: %j', (source, heading) => {
  expect(wikiPageHeading(source)).toBe(heading)
})
