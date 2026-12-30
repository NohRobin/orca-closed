// What a reader sees of a page's Markdown source. Hidden parts turn into spaces, so an offset in the
// shown text is the same offset in the source.

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/
const FRONT_MATTER = /^---[ \t]*\n(?=[^\s:#][^:\n]*:(?:[ \t]|\n))(?:.*\n)*?---[ \t]*(?:\n|$)/
const HIDDEN_START = /<(?:!--|a\s)/i
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/
const CODE_OR_HIDDEN =
  /(`+)(?!`).*?[^`]\1(?!`)|<!--|<a\s+(?:id|name)=(?:"[^"]*"|'[^']*')\s*>\s*<\/a>/gi
const LINE_END = /[\n\r\u2028\u2029]/g

export type WikiTextLine = { line: string; at: number; code: boolean }

/** A page's lines, telling those of a fenced code block apart. */
export function wikiTextLines(text: string): WikiTextLine[] {
  const lines: WikiTextLine[] = []
  let fence = ''
  for (let at = 0; at < text.length;) {
    const end = text.indexOf('\n', at)
    const next = end === -1 ? text.length : end + 1
    const line = text.slice(at, end === -1 ? next : end)
    const [, marks = '', info = ''] = FENCE.exec(line) ?? []
    const opens = !fence && marks !== '' && !(marks[0] === '`' && info.includes('`'))
    lines.push({ line, at, code: fence !== '' || opens })
    if (fence) {
      fence = marks.startsWith(fence) && !info.trim() ? '' : fence
    } else if (opens) {
      fence = marks
    }
    at = next
  }
  return lines
}

// A heading can hold a very long run of blanks. These look at each character once, which a pattern
// that ends in `$` does not: it tries again from every blank.
const isIndent = (char: string | undefined): boolean => char === ' ' || char === '\t'

/** Where the blanks right before `end` start. */
export function blanksStart(text: string, end: number, isBlank = isIndent): number {
  let start = end
  while (start > 0 && isBlank(text[start - 1])) {
    start -= 1
  }
  return start
}

/** A heading without the ` ##` that may close it. */
export function withoutClosingMarks(heading: string, isBlank = isIndent): string {
  let marks = blanksStart(heading, heading.length, isBlank)
  const end = marks
  while (heading[marks - 1] === '#') {
    marks -= 1
  }
  const text = blanksStart(heading, marks, isBlank)
  return marks < end && text < marks ? heading.slice(0, text) : heading
}

/** Where the `{#name}`, or the same as an MDX comment, that ends at `end` starts, and the name. */
function headingId(heading: string, end: number): { start: number; id: string } | null {
  if (heading[end - 1] !== '}') {
    return null
  }
  if (heading.endsWith('*/}', end)) {
    const line = [...heading.slice(0, end).matchAll(LINE_END)].at(-1)?.index ?? -1
    const start = heading.indexOf('{/*', line + 1)
    if (start !== -1 && start + 3 <= end - 3) {
      return { start, id: heading.slice(start + 3, end - 3).replace(/^[ \t]+/, '') }
    }
  }
  const start = heading.lastIndexOf('{', end - 1)
  const id = heading.slice(start + 2, end - 1)
  return start !== -1 && heading[start + 1] === '#' && /^[^\s}]+$/.test(id) ? { start, id } : null
}

/** The address a heading gives itself at its end, and the heading without it. */
export function splitHeadingId(heading: string): { text: string; id?: string } {
  const found = headingId(heading, blanksStart(heading, heading.length))
  if (!found) {
    return { text: heading }
  }
  const id = found.id.slice(0, blanksStart(found.id, found.id.length))
  return { text: heading.slice(0, blanksStart(heading, found.start)), ...(id ? { id } : {}) }
}

const blank = (text: string): string => text.replace(/[^\n]/g, ' ')

const blanked = (text: string, start: number, end: number): string =>
  text.slice(0, start) + blank(text.slice(start, end)) + text.slice(end)

export function hideFrontMatter(text: string): string {
  return blanked(text, 0, FRONT_MATTER.exec(text)?.[0].length ?? 0)
}

/** Comments, and marks such as `<a id="usage"></a>` that only name a place. */
function hiddenRanges(text: string): [number, number][] {
  const ranges: [number, number][] = []
  let shownFrom = 0
  for (const { line, at, code } of wikiTextLines(text)) {
    if (code || at + line.length <= shownFrom || !HIDDEN_START.test(line)) {
      continue
    }
    for (const { 0: found, index } of line.matchAll(CODE_OR_HIDDEN)) {
      const start = at + index
      if (found.startsWith('`') || start < shownFrom) {
        continue
      }
      if (found !== '<!--') {
        ranges.push([start, start + found.length])
        continue
      }
      const end = text.indexOf('-->', start + 4)
      if (end !== -1 || !line.slice(0, index).trim()) {
        shownFrom = end === -1 ? text.length : end + 3
        ranges.push([start, shownFrom])
      }
    }
  }
  return ranges
}

/** The text without front matter, comments and the addresses headings give themselves. */
export function wikiShownText(source: string): string {
  let text = hideFrontMatter(source)
  if (HIDDEN_START.test(text)) {
    let shown = ''
    let from = 0
    for (const [start, end] of hiddenRanges(text)) {
      shown += text.slice(from, start) + blank(text.slice(start, end))
      from = end
    }
    text = shown + text.slice(from)
  }
  if (!/\{[#/]/.test(text)) {
    return text
  }
  const lines = wikiTextLines(text)
  return lines
    .map(({ line, at, code }, index) => {
      const { at: next = text.length, line: following = '' } = lines[index + 1] ?? {}
      const heading = /^ {0,3}#{1,6}\s/.test(line) || (line.trim() && UNDERLINE.test(following))
      const shown = heading && !code ? splitHeadingId(withoutClosingMarks(line)) : { text: line }
      return (shown.id ? shown.text.padEnd(line.length) : line) + text.slice(at + line.length, next)
    })
    .join('')
}

const plainHeading = (heading: string): string =>
  splitHeadingId(heading)
    .text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, '')
    .replace(/[`*]|~~|(?<!\w)_+|_+(?!\w)/g, '')
    .replace(/\\([^\w\s])/g, '$1')
    .trim()

/** The large heading the text starts with; logos and badges may stand before it. */
export function wikiBodyHeading(shown: string): string | null {
  const match = /^(?: {0,3}#[ \t]+(\S.*)| {0,3}(\S.*)\n {0,3}=+[ \t]*)$/m.exec(shown)
  if (!match) {
    return null
  }
  const before = shown
    .slice(0, match.index)
    .replace(/<[^>]*>/g, '')
    .replace(/\[?!\[[^\]]*\]\([^)]*\)(?:\]\([^)]*\))?/g, '')
  const heading = plainHeading(withoutClosingMarks(match[1] ?? match[2]!))
  return before.trim() === '' && heading ? heading : null
}

/** The lines between the marks of a page's front matter. */
export const wikiFrontMatterYaml = (source: string): string =>
  FRONT_MATTER.exec(source)?.[0].replace(/^.*\n|---[ \t]*\n?$/g, '') ?? ''

export function wikiFrontMatterTitle(source: string): string | null {
  const title = /^title:[ \t]*(.+)$/m.exec(wikiFrontMatterYaml(source))?.[1]
  return title?.trim().replace(/^(['"])(.*)\1$/, '$2') || null
}

/** What a page calls itself: its large heading, else the title in its front matter. */
export function wikiPageHeading(source: string, shown = wikiShownText(source)): string | null {
  return wikiBodyHeading(shown) ?? wikiFrontMatterTitle(source)
}
