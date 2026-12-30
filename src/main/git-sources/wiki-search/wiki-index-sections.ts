import { createHash } from 'node:crypto'
import { setImmediate } from 'node:timers/promises'
import type { GitWikiPage } from '../git-wiki-pages'
import { wikiSections, type WikiSection } from './wiki-sections'

export type IndexedSection = WikiSection & { page: GitWikiPage; hash: string }

const PAGES_PER_TURN = 40

/** A section without the long blanks that hidden parts leave at the ends of its lines. */
export const sectionText = ({ page, start, end }: IndexedSection): string =>
  page.text
    .slice(start, end)
    .replace(/ {3,}/g, (blanks, at: number, text: string) =>
      /^(?:$|[\n\r\u2028\u2029])/.test(text.charAt(at + blanks.length)) ? '' : blanks
    )

/** What the model reads for a section: its page's title says what a short section is about. */
export const sectionInput = (section: IndexedSection): string =>
  `${section.page.title}\n${sectionText(section)}`

const known = new WeakMap<readonly GitWikiPage[], Promise<IndexedSection[]>>()

async function sectionsOf(pages: readonly GitWikiPage[]): Promise<IndexedSection[]> {
  const sections: IndexedSection[] = []
  for (const [index, page] of pages.entries()) {
    if (index % PAGES_PER_TURN === PAGES_PER_TURN - 1) {
      await setImmediate()
    }
    for (const part of wikiSections(page.text)) {
      const section = { ...part, page, hash: '' }
      section.hash = createHash('sha256').update(sectionInput(section)).digest('hex')
      sections.push(section)
    }
  }
  return sections
}

/** A snapshot's pages never change, so they are cut and hashed once while in use. */
export function indexedSections(pages: readonly GitWikiPage[]): Promise<IndexedSection[]> {
  const sections = known.get(pages) ?? sectionsOf(pages)
  known.set(pages, sections)
  return sections
}
