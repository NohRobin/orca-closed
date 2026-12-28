import { expect, it } from 'vitest'
import { wikiLinks, wikiPageWebAddress, type WikiOrigin } from './wiki-links'

const origin: WikiOrigin = {
  url: 'http://git.test:3000/team/app.git',
  docs: { folder: 'docs', revision: { kind: 'branch', name: 'feature/문서' } }
}
const src = 'http://git.test:3000/team/app/src/branch/feature/%EB%AC%B8%EC%84%9C'
const page = (path: string) => ({ path, title: path.slice(5, -3) })
const from = page('docs/guide/a-b 100%.md')
const links = wikiLinks(
  [
    page('docs/README.md'),
    from,
    page('docs/guide/a b 100%.md'),
    page('docs/guide/README.md'),
    page('docs/reference/README.md'),
    page('docs/reference/setup.md'),
    page('docs/guide/setup.md')
  ],
  origin
)
const openPage = (path: string, anchor?: string) => ({
  kind: 'page',
  path,
  ...(anchor ? { anchor } : {})
})
const web = (path: string) => ({ kind: 'web', url: path.startsWith('http') ? path : src + path })

it.each([
  ['setup.md#%EC%84%A4%EC%B9%98', openPage('docs/guide/setup.md', '설치')],
  ['../reference/setup.md', openPage('docs/reference/setup.md')],
  ['/docs/reference/setup.md', openPage('docs/reference/setup.md')],
  ['a%20b%20100%25.md', openPage('docs/guide/a b 100%.md')],
  ['a-b%20100%25.md', openPage('docs/guide/a-b 100%.md')],
  ['../reference/', openPage('docs/reference/README.md')],
  ['..', openPage('docs/README.md')],
  [`${src}/docs/guide/setup.md#x`, openPage('docs/guide/setup.md', 'x')],
  ['#절', { kind: 'anchor', anchor: '절' }],
  ['../../LICENSE.md', web('/LICENSE.md')],
  ['../../src/a b.ts#L3', web('/src/a%20b.ts#L3')],
  ['http://git.test:3000/team/app/issues/3', web('http://git.test:3000/team/app/issues/3')],
  ['../../../other/x.md', { kind: 'blocked' }],
  ['..%2f..%2F%2e%2e/other/x.md', { kind: 'blocked' }],
  [`${src}/../../../../secret.md`, { kind: 'blocked' }],
  ['..\\..\\x.md', { kind: 'blocked' }],
  ['//share/x.md', { kind: 'blocked' }],
  ['file:///etc/passwd', { kind: 'blocked' }],
  ['javascript:alert(1)', { kind: 'blocked' }],
  ['http://user:pw@git.test/x', { kind: 'blocked' }]
])('leads %s where Gitea would, and never above the repository', (href, target) => {
  expect(links.resolve(href, from)).toEqual(target)
})

it.each([
  ['../images/a.png', 'docs/images/a.png'],
  ['../../assets/a%20b.png?raw=true', 'assets/a b.png'],
  ['http://git.test:3000/team/app/raw/branch/feature/%EB%AC%B8%EC%84%9C/a.png', 'a.png'],
  ['../../../a.png', null],
  ['%2e%2e/%2e%2e/%2e%2e/a.png', null],
  ['https://outside.test/a.png', null],
  ['http://git.test:3000/other/app/raw/branch/main/a.png', null]
])('finds the image %s only inside the repository', (href, path) => {
  expect(links.imagePath(href, from)).toBe(path)
})

it('opens a page in Gitea on its branch', () => {
  expect(wikiPageWebAddress(origin, from.path)).toBe(`${src}/docs/guide/a-b%20100%25.md`)
})

it.each([
  ['http://git.test/팀/문서/src/branch/main/docs/%EA%B0%80.md#절', 'docs/가.md'],
  ['/팀/문서/src/branch/main/docs/가.md', 'docs/가.md'],
  ['http://git.test/%ED%8C%80/%EB%AC%B8%EC%84%9C/src/branch/main/docs/가.md', 'docs/가.md']
])('knows its own repository in %s, encoded or not', (href, path) => {
  const korean: WikiOrigin = {
    url: 'http://git.test/팀/문서.git',
    docs: { folder: '', revision: { kind: 'branch', name: 'main' } }
  }
  const own = wikiLinks([page(path)], korean)
  expect(own.resolve(href, page('README.md'))).toMatchObject({ kind: 'page', path })
  const image = href.replace(/src(?=.branch)/, 'raw').replace(/[^/]*$/, '그림.png')
  expect(own.imagePath(image, page('README.md'))).toBe('docs/그림.png')
  expect(own.imagePath(image.replace('docs/', '../../../../'), page('README.md'))).toBeNull()
})
