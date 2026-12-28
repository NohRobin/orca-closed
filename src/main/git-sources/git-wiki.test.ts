import { expect, it } from 'vitest'
import { giteaWikiTitle } from './git-wiki-pages'
import { searchGitWiki } from './git-wiki-search'

it.each([
  ['Home.md', 'Home'],
  ['배포-가이드.md', '배포 가이드'],
  ['CI-CD.-.md', 'CI-CD'],
  ['Q%26A%3A-vpn.md', 'Q&A: vpn'],
  ['운영/장애-대응.md', '운영/장애 대응'],
  ['100%25.md', '100%'],
  ['broken%zz.md', 'broken%zz']
])('reads the Gitea page name %s', (path, title) => {
  expect(giteaWikiTitle(path)).toBe(title)
})

const pages = [
  ['배포 가이드', '# 배포 절차\n운영 배포는 매주 화요일 오후 3시에 한다.\n승인자는 팀장이다.'],
  ['휴가 규정', '# 연차\n연차는 3일 전에 신청한다. 배포 담당자는 대체자를 정한다.'],
  ['VPN 접속', '# 접속\nVPN 계정은 헬프데스크에 신청한다.']
].map(([title, text]) => ({ path: `${title}.md`, title: title!, text: text!, ref: `t:${title}` }))
const found = (query: string): string[] => searchGitWiki(pages, query).map(({ title }) => title)

it('ranks the page a Korean question is about first', () => {
  expect(found('배포는 언제 하나요?')).toEqual(['배포 가이드', '휴가 규정'])
  expect(found('연차를 신청하려면')[0]).toBe('휴가 규정')
  expect(found('vpn')).toEqual(['VPN 접속'])
  expect(found('구내식당')).toEqual([])
  expect(searchGitWiki(pages, '화요일')[0]!.snippet).toContain('매주 화요일 오후 3시')
})

it('finds text typed in a decomposed form', () => {
  expect(found('휴가'.normalize('NFD'))).toEqual(['휴가 규정'])
})
