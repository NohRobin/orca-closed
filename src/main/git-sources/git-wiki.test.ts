import { expect, it } from 'vitest'
import { wikiLinks } from '../../shared/git-sources/wiki-links'
import { visitWikiReferences } from '../../shared/git-sources/wiki-markdown'
import { wikiImageInfo } from './git-wiki-images'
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

it('only resolves image references inside the same wiki tree', () => {
  const origin = { url: 'http://127.0.0.1:3300/git/team/wiki' }
  const page = { path: 'Home.md', title: 'Home' }
  const resolver = wikiLinks([], origin)
  const images: (string | null)[] = []
  visitWikiReferences(
    `
<img src="/images/a.png" width="80" onerror="alert(1)">

[[images/b.png]]

![Raw](http://127.0.0.1:3300/git/team/wiki/wiki/raw/images/c.png)

![Offsite](https://outside.test/images/d.png)
![Escape](images/%2e%2e/d.png)
![Network share](images/%5cserver/d.png)
![Normalized escape](http://127.0.0.1:3300/git/team/wiki/wiki/raw/tmp/../images/e.png)

<picture><source srcset="https://outside.test/hidden.png"></picture>
`,
    origin,
    (node) => {
      if (node.type === 'image') {
        images.push(resolver.imagePath(node.url, page))
      }
    }
  )
  expect(images).toEqual(['images/a.png', 'images/b.png', 'images/c.png', null, null, null, null])
})

const NS = 'xmlns="http://www.w3.org/2000/svg"'
it.each([
  [`<svg ${NS} width="800" height="395px">`, { mime: 'image/svg+xml', width: 800, height: 395 }],
  [
    `\uFEFF<?xml version="1.0"?>\n<!-- <svg> -->\n<svg ${NS} width="100%" viewBox="0 0 20,10">`,
    { mime: 'image/svg+xml', width: 20, height: 10 }
  ],
  [`<?xml-stylesheet href="http://x.test/a.css"?><svg ${NS}>`, null],
  [`<!DOCTYPE svg [<!ENTITY a "b">]><svg ${NS}>`, null],
  [`<html><svg ${NS}></svg></html>`, null],
  ['<svg>', null]
])('knows a drawing by its content: %s', (text, info) => {
  expect(wikiImageInfo(Buffer.from(text))).toEqual(info)
})

it("knows a Korean wiki's own addresses, and keeps raw files inside it", () => {
  const home = { path: 'Home.md', title: 'Home' }
  const links = wikiLinks([home], { url: 'http://git.test/팀/문서' })
  for (const site of ['http://git.test', '']) {
    expect(links.resolve(`${site}/팀/문서/wiki/Home`, home)).toEqual({
      kind: 'page',
      path: 'Home.md'
    })
    expect(links.imagePath(`${site}/팀/문서/wiki/raw/그림.png`, home)).toBe('그림.png')
    expect(links.resolve(`${site}/팀/문서/wiki/raw/..%2f..%2fsecret.txt`, home)).toEqual({
      kind: 'missing'
    })
  }
})
