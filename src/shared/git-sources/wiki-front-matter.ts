// What a page's front matter says it is about, for finding it. Lenient: a broken field is left out.
import { parseYamlFrontmatter } from '../skills/discovery/skill-metadata'
import { wikiFrontMatterTitle, wikiFrontMatterYaml } from './wiki-shown-text'

export type WikiFrontMatter = {
  title?: string
  summary?: string
  description?: string
  tags?: string[]
}

// A page can be 1 MB of front matter; what describes a page is short.
const MAX_YAML_CHARS = 20_000
const MAX_TEXT_CHARS = 1_000
const MAX_TAGS = 50
const MAX_TAG_CHARS = 100
const INLINE_ITEM = /\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')|[^,]+/g

const short = (text: string, limit: number): string =>
  text.replace(/\s+/g, ' ').trim().slice(0, limit)

/** A block or inline list, or words with commas between them. */
function tagsOf(value: string | string[] | undefined): string[] {
  const items =
    typeof value === 'string'
      ? (value.replace(/^\[|\]$/g, '').match(INLINE_ITEM) ?? []).map((item) =>
          item.trim().replace(/^(['"])(.*)\1$/, '$2')
        )
      : (value ?? [])
  const tags = items.map((item) => short(item, MAX_TAG_CHARS)).filter(Boolean)
  return [...new Set(tags)].slice(0, MAX_TAGS)
}

export function wikiFrontMatter(source: string): WikiFrontMatter {
  const yaml = wikiFrontMatterYaml(source)
  if (!yaml) {
    return {}
  }
  const data = parseYamlFrontmatter(yaml.slice(0, MAX_YAML_CHARS))
  const textOf = (value: string | string[] | undefined): string =>
    typeof value === 'string' ? short(value, MAX_TEXT_CHARS) : ''
  const title = short(wikiFrontMatterTitle(source) ?? '', MAX_TEXT_CHARS)
  const summary = textOf(data.summary)
  const description = textOf(data.description)
  const tags = tagsOf(data.tags)
  return {
    ...(title ? { title } : {}),
    ...(summary ? { summary } : {}),
    ...(description ? { description } : {}),
    ...(tags.length > 0 ? { tags } : {})
  }
}
