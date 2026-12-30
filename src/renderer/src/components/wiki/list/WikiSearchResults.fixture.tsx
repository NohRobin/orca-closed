import { createRef } from 'react'
import type { GitWikiListed } from '../../../../../shared/git-sources/git-wiki'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { WikiSearchResults } from './WikiSearchResults'

const ID = '0123456789abcdef'
const wikis: GitWikiListed[] = [
  {
    id: ID,
    name: 'team/agents',
    url: 'http://git.internal/team/agents',
    pages: [
      { path: '안내.md', title: '안내', heading: '출장비 청구' },
      { path: '운영/기준.md', title: '운영/기준' }
    ]
  }
]

export const frontMatter = defineFixture({
  width: 288,
  render: () => (
    <WikiSearchResults
      listRef={createRef()}
      wikis={wikis}
      query="영수증 분실"
      search={{
        answer: {
          key: '',
          result: {
            method: 'keyword',
            titles: [],
            hits: [
              {
                ref: 'team/agents:안내.md',
                title: '안내',
                heading: '출장비 청구',
                summary:
                  '출장 후 비용 청구 기한, 필요한 증빙, 증빙 분실 시 처리 방법, 지급일을 안내합니다.',
                tags: ['출장비', '경비청구', '증빙', '영수증', '지급일', '그룹웨어'],
                snippet: '',
                place: {
                  id: ID,
                  path: '안내.md',
                  match: {
                    heading: '증빙이 없을 때',
                    offset: 100,
                    text: '영수증을 잃어버렸으면 분실 사유서를 쓰고 카드 승인 내역을 함께 낸다.'
                  }
                }
              },
              {
                ref: 'team/agents:운영/기준.md',
                title: '운영/기준',
                snippet: '',
                place: {
                  id: ID,
                  path: '운영/기준.md',
                  match: { heading: '', offset: 0, text: '사유서는 5년 동안 보관한다.' }
                }
              }
            ]
          }
        },
        pending: false,
        searchNow: () => {}
      }}
      onOpen={() => {}}
      onOpenSettings={() => {}}
    />
  )
})
