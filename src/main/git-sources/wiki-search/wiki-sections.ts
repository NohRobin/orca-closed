// Cuts a wiki page where its headings are. The parts join back into the exact page, so an offset in
// one is an offset `wiki read` takes, and a heading inside a code block cuts nothing.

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
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/

const headingText = (line: string): string =>
  line
    .replace(/^#{1,6}\s+/, '')
    .replace(/\s*\{\/\*.*?\*\/\}/g, '')
    .replace(/\s+#+\s*$/, '')
    .trim()

function linesOf(text: string): { line: string; at: number }[] {
  const lines: { line: string; at: number }[] = []
  for (let at = 0; at < text.length;) {
    const end = text.indexOf('\n', at)
    const next = end === -1 ? text.length : end + 1
    lines.push({ line: text.slice(at, end === -1 ? next : end), at })
    at = next
  }
  return lines
}

function headingSections(text: string): WikiSection[] {
  const sections: WikiSection[] = [{ heading: '', start: 0, end: text.length }]
  let fence = ''
  for (const { line, at } of linesOf(text)) {
    const [, marks = '', info = ''] = FENCE.exec(line) ?? []
    if (fence) {
      const closes = marks.startsWith(fence) && !info.trim()
      fence = closes ? '' : fence
    } else if (marks && !(marks[0] === '`' && info.includes('`'))) {
      fence = marks
    } else if (HEADING.test(line)) {
      sections.at(-1)!.end = at
      sections.push({ heading: headingText(line), start: at, end: text.length })
    }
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
