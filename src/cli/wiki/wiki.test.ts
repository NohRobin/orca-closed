import { expect, it, vi } from 'vitest'
import type { GitWikiPageResult, GitWikiSearchResult } from '../../shared/git-sources/git-wiki'
import { RuntimeClient } from '../runtime/client'
import { WIKI_HANDLERS } from './wiki'

const REF = 'team/docs:$(example) `x` %PATH% & "y".md'
const DOC_ID = 'doc-0123456789abcdef'

async function printed(
  command: 'wiki search' | 'wiki read',
  result: GitWikiSearchResult | GitWikiPageResult
): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
  const client = new RuntimeClient()
  vi.spyOn(client, 'call').mockResolvedValue({
    id: '1',
    ok: true,
    result,
    _meta: { runtimeId: 'x' }
  })
  const flags = new Map([[command === 'wiki search' ? 'query' : 'page', 'x']])
  await WIKI_HANDLERS[command]!({ client, flags, cwd: '/', json: false })
  const output = log.mock.calls.flat().join('\n')
  log.mockRestore()
  return output
}

const hit = { ref: REF, title: '예시', snippet: '발췌' }
const searches: GitWikiSearchResult[] = [
  { method: 'keyword', hits: [hit], titles: [] },
  {
    method: 'semantic',
    hits: [{ ...hit, sections: [{ heading: '절', text: '본문', offset: 6000 }] }],
    titles: []
  }
]
const page = { ref: REF, title: '예시', text: '본문', offset: 0, nextOffset: 6000 }

// closed.10 and older give a page no number, and its path could hold what a shell runs.
it('shows the path of a page without a number only as its place', async () => {
  const read = await printed('wiki read', page)
  const byKeywords = await printed('wiki search', searches[0]!)
  const byMeaning = await printed('wiki search', searches[1]!)
  for (const output of [byKeywords, byMeaning, read]) {
    const lines = output.split('\n').filter((line) => line.includes('$(example)'))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^ *문서 위치: |^Page: /)
    expect(output).not.toMatch(/ref: |--offset|wiki read (?!null)/)
    expect(output).toContain('closed.11')
  }
  expect(read).toContain('6000')
})

it('reads a page with a number, and reads on, by the number', async () => {
  const found = await printed('wiki search', {
    ...searches[1]!,
    hits: searches[1]!.hits.map((one) => ({ ...one, docId: DOC_ID }))
  })
  expect(found).toContain(`ref: ${DOC_ID}\n문서 위치: ${REF}`)
  expect(found).toContain('[절, --offset 6000]')
  const read = await printed('wiki read', { ...page, docId: DOC_ID })
  expect(read).toContain(`wiki read ${DOC_ID} --offset 6000]`)
  expect(`${found}${read}`).not.toContain('closed.11')
})
