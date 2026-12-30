// Cuts a wiki page where its headings are. The parts join back into the exact page, so an offset in
// one is an offset `wiki read` takes, and a heading inside a code block cuts nothing.
import type { GitWikiRest } from '../../../shared/git-sources/git-wiki'
import {
  blanksStart,
  splitHeadingId,
  wikiTextLines,
  withoutClosingMarks
} from '../../../shared/git-sources/wiki-shown-text'

export type WikiSection = {
  /** The heading line's own text; empty before a page's first heading. */
  heading: string
  /** Characters of the page: `start` up to `end`. */
  start: number
  end: number
}

/** Under 8,192 tokens in Korean, English and code alike: 1.4 tokens a character would still fit. */
export const MAX_SECTION_CHARS = 6_000

const HEADING = /^#{1,6}\s/

const isSpace = (char: string | undefined): boolean => char !== undefined && !char.trim()

/** The text without the MDX comments inside it, each with the blanks before it. */
function withoutComments(text: string): string {
  let shown = ''
  let from = 0
  for (let at = text.indexOf('{/*'); at !== -1; at = text.indexOf('{/*', at)) {
    const end = text.indexOf('*/}', at + 3)
    if (end === -1) {
      break
    }
    const lineEnd = text.slice(at, end).search(/[\n\r\u2028\u2029]/)
    if (lineEnd !== -1) {
      at += lineEnd
      continue
    }
    shown += text.slice(from, Math.max(from, blanksStart(text, at, isSpace)))
    from = end + 3
    at = from
  }
  return shown + text.slice(from)
}

const headingText = (line: string): string =>
  withoutClosingMarks(withoutComments(splitHeadingId(line.replace(/^#{1,6}\s+/, '')).text), isSpace)
    .replaceAll('`', '')
    .trim()

export function wikiHeadings(text: string): GitWikiRest['headings'] {
  return wikiTextLines(text)
    .filter(({ line, code }) => !code && HEADING.test(line))
    .map(({ line, at }) => ({ heading: headingText(line), level: line.search(/\s/), offset: at }))
}

function headingSections(text: string): WikiSection[] {
  const sections: WikiSection[] = [{ heading: '', start: 0, end: text.length }]
  for (const { heading, offset } of wikiHeadings(text)) {
    sections.at(-1)!.end = offset
    sections.push({ heading, start: offset, end: text.length })
  }
  return sections
}

/** Where to cut at most `limit` characters after `start`: a blank line, else a line, else a space. */
function cutPoint(text: string, start: number, limit: number): number {
  const window = text.slice(start, start + limit)
  for (const mark of ['\n\n', '\n', ' ']) {
    const at = window.lastIndexOf(mark)
    if (at >= limit / 2) {
      return start + at + mark.length
    }
  }
  // Not between the halves of one character, such as an emoji.
  const last = window.charCodeAt(limit - 1)
  return start + limit - (last >= 0xd800 && last <= 0xdbff ? 1 : 0)
}

export function splitWikiText(
  text: string,
  section: WikiSection,
  limit: number
): [WikiSection, ...WikiSection[]] {
  if (section.end - section.start <= limit) {
    return [section]
  }
  const cut = cutPoint(text, section.start, limit)
  return [{ ...section, end: cut }, ...splitWikiText(text, { ...section, start: cut }, limit)]
}

export function wikiSections(text: string): WikiSection[] {
  return headingSections(text)
    .flatMap((section) => splitWikiText(text, section, MAX_SECTION_CHARS))
    .filter(({ start, end }) => text.slice(start, end).trim())
}
