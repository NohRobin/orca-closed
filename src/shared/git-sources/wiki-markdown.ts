import type {
  Definition,
  Emphasis,
  Heading,
  Image,
  Link,
  Parent,
  PhrasingContent,
  Root,
  RootContent
} from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { decoded } from './docs-links'
import { splitHeadingId } from './wiki-shown-text'
import type { WikiLinks, WikiLinkTarget, WikiOrigin } from './wiki-links'

const WIKI_NAME = 'wiki-name:'
const WIKI_IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico)(?:[?#].*)?$/i

function htmlAttributes(name: string, value: string): Map<string, string> | null {
  const tag = /^\s*<([a-z]+)\s+((?:"[^"]*"|'[^']*'|[^"'<>])*)>\s*(?:<\/\1>\s*)?$/i.exec(value)
  if (tag?.[1]!.toLowerCase() !== name) {
    return null
  }
  const attrs = new Map<string, string>()
  for (const [, name, double, single, bare] of tag[2]!.matchAll(
    /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=`<>]+)))?/g
  )) {
    const key = name!.toLowerCase()
    if (!attrs.has(key)) {
      attrs.set(key, double ?? single ?? bare ?? '')
    }
  }
  return attrs
}

function htmlImage(value: string): Image | undefined {
  const attrs = htmlAttributes('img', value)
  const url = attrs?.get('src')
  return url
    ? { type: 'image', url, alt: attrs?.get('alt') ?? '', title: attrs?.get('title') }
    : undefined
}

/** `<a id="usage"></a>`, which marks the place a link to `#usage` goes. */
function htmlAnchor(value: string): Emphasis | undefined {
  const attrs = htmlAttributes('a', value)
  const id = attrs?.get('id') || attrs?.get('name')
  return id && !attrs?.has('href')
    ? { type: 'emphasis', children: [], data: { hName: 'span', hProperties: { id } } }
    : undefined
}

function takeHeadingId(heading: Heading): void {
  const last = heading.children.at(-1)
  if (last?.type !== 'text') {
    return
  }
  const { text, id } = splitHeadingId(last.value)
  if (id) {
    last.value = text
    heading.data = { ...heading.data, hProperties: { ...heading.data?.hProperties, id } }
  }
}

const isBlankText = (node: RootContent): boolean => node.type === 'text' && !node.value.trim()
const isAnchor = (node: RootContent): boolean =>
  node.type === 'emphasis' && node.data?.hName === 'span'

function wikiInline(text: string): PhrasingContent[] {
  const nodes: PhrasingContent[] = []
  let end = 0
  for (const match of text.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    const start = match.index
    if (start > end) {
      nodes.push({ type: 'text', value: text.slice(end, start) })
    }
    const [caption, target = caption!] = match[1]!.split('|', 2).map((part) => part.trim())
    nodes.push(
      WIKI_IMAGE.test(target)
        ? { type: 'image', url: target, alt: caption === target ? '' : caption }
        : {
            type: 'link',
            // Encoded, or Markdown's own encoding would change some of the names.
            url: WIKI_NAME + encodeURIComponent(target.toWellFormed()),
            children: [{ type: 'text', value: caption! }]
          }
    )
    end = start + match[0].length
  }
  if (end < text.length) {
    nodes.push({ type: 'text', value: text.slice(end) })
  }
  return nodes
}

/** Only stand-alone img tags and link targets survive as Markdown. All other HTML is discarded.
 *  `[[name]]` links pages of a wiki; in a repository's own files Gitea shows it as it is. */
export function remarkWikiMarkup({ names = true } = {}): (root: Root) => void {
  return (root) => {
    const convert = (parent: Parent, inLink = false): void => {
      parent.children = parent.children.flatMap((node): RootContent[] => {
        if (node.type === 'html') {
          const image = htmlImage(node.value) ?? htmlAnchor(node.value)
          if (!image) {
            return []
          }
          return parent.type === 'root' ||
            parent.type === 'blockquote' ||
            parent.type === 'listItem'
            ? [{ type: 'paragraph', children: [image], position: node.position }]
            : [image]
        }
        if (node.type === 'text' && names && !inLink && node.value.includes('[[')) {
          return wikiInline(node.value).map((part) => ({ ...part, position: node.position }))
        }
        if (node.type === 'heading') {
          takeHeadingId(node)
        }
        if ('children' in node) {
          convert(node, inLink || node.type === 'link' || node.type === 'linkReference')
        }
        if (
          node.type === 'paragraph' &&
          node.children.some(isAnchor) &&
          node.children.every((child) => isAnchor(child) || isBlankText(child))
        ) {
          // A paragraph would leave an empty line above the heading it marks.
          node.data = { ...node.data, hName: 'div' }
        }
        return [node]
      })
    }
    convert(root)
  }
}

export function wikiMarkdownLink(
  links: WikiLinks,
  page: { path: string; title: string },
  url: string
): WikiLinkTarget {
  return url.startsWith(WIKI_NAME)
    ? links.resolveName(decoded(url.slice(WIKI_NAME.length)), page)
    : links.resolve(url, page)
}

const parserFor = (names: boolean) =>
  unified().use(remarkParse).use(remarkGfm).use(remarkWikiMarkup, { names }).freeze()
const wikiParser = parserFor(true)
const docsParser = parserFor(false)

export function visitWikiReferences(
  markdown: string,
  { docs }: WikiOrigin,
  visit: (node: Image | Link, offset: number) => void
): void {
  if (!markdown.includes('[') && !markdown.includes('<')) {
    return
  }
  const parser = docs ? docsParser : wikiParser
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: remark parses an mdast Root; the transforms preserve it.
  const root = parser.runSync(parser.parse(markdown)) as Root
  const definitions = new Map<string, Definition>(
    root.children.flatMap((node) => (node.type === 'definition' ? [[node.identifier, node]] : []))
  )
  const walk = (parent: Parent, parentOffset: number): void => {
    for (const node of parent.children) {
      const offset = node.position?.start.offset ?? parentOffset
      if (node.type === 'link' || node.type === 'image') {
        visit(node, offset)
      } else if (node.type === 'linkReference' || node.type === 'imageReference') {
        const definition = definitions.get(node.identifier)
        if (definition) {
          const { url } = definition
          visit(
            node.type === 'linkReference'
              ? { type: 'link', children: node.children, url }
              : { type: 'image', alt: node.alt, url },
            offset
          )
        }
      }
      if ('children' in node) {
        walk(node, offset)
      }
    }
  }
  walk(root, 0)
}
