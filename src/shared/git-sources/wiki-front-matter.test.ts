import { expect, it } from 'vitest'
import { wikiFrontMatter } from './wiki-front-matter'

const page = (...lines: string[]): string => ['---', ...lines, '---', '# 본문'].join('\n')

it.each([
  [
    page(
      'title: "출장비"',
      'summary: 요약: 콜론이 든 글',
      'tags:',
      '  - 정산',
      '  - "영수증, 분실"'
    ),
    { title: '출장비', summary: '요약: 콜론이 든 글', tags: ['정산', '영수증, 분실'] }
  ],
  [
    page('description: >-', '  두 줄로', '  쓴 설명', `tags: [정산, "a, b", 'c', 정산]`),
    { description: '두 줄로 쓴 설명', tags: ['정산', 'a, b', 'c'] }
  ],
  [page('tags: 정산, 영수증'), { tags: ['정산', '영수증'] }],
  // One broken field doesn't take the others with it.
  [
    page('title: 제목', 'summary: "닫지 않음', 'tags: [정산, 영수증'),
    { title: '제목', summary: '"닫지 않음', tags: ['정산', '영수증'] }
  ],
  [page('summary:', 'tags: []', 'tag'), {}],
  ['---\nsummary: 닫는 줄이 없음\n# 본문', {}],
  ['# 본문\n---\nsummary: 본문의 글\n---\n', {}]
])('reads what front matter says of a page: %j', (source, about) => {
  expect(wikiFrontMatter(source)).toEqual(about)
})
