import type { Definition, Image, Link, Parent, PhrasingContent, Root, RootContent } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { WikiLinks, WikiLinkTarget } from './wiki-links'

const WIKI_NAME = 'wiki-name:'
const WIKI_IMAGE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|ico)(?:[?#].*)?$/i

export const wikiMarkdownPlugins = [remarkGfm, remarkWikiMarkup]

function htmlImage(value: string): Image | undefined {
  const tag = /^\s*<img\s+((?:"[^"]*"|'[^']*'|[^"'<>])*)>\s*$/i.exec(value)
  if (!tag) {
    return
  }
  const attrs = new Map<string, string>()
  for (const [, name, double, single, bare] of tag[1]!.matchAll(
    /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=`<>]+)))?/g
  )) {
    const key = name!.toLowerCase()
    if (!attrs.has(key)) {
      attrs.set(key, double ?? single ?? bare ?? '')
    }
  }
  const url = attrs.get('src')
  return url
    ? { type: 'image', url, alt: attrs.get('alt') ?? '', title: attrs.get('title') }
    : undefined
}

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
            url: WIKI_NAME + target,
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

/** Only stand-alone img tags become Markdown images. All other HTML is discarded. */
export function remarkWikiMarkup(): (root: Root) => void {
  return (root) => {
    const convert = (parent: Parent, inLink = false): void => {
      parent.children = parent.children.flatMap((node): RootContent[] => {
        if (node.type === 'html') {
          const image = htmlImage(node.value)
          if (!image) {
            return []
          }
          return parent.type === 'root' ||
            parent.type === 'blockquote' ||
            parent.type === 'listItem'
            ? [{ type: 'paragraph', children: [image], position: node.position }]
            : [image]
        }
        if (node.type === 'text' && !inLink && node.value.includes('[[')) {
          return wikiInline(node.value).map((part) => ({ ...part, position: node.position }))
        }
        if ('children' in node) {
          convert(node, inLink || node.type === 'link' || node.type === 'linkReference')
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
    ? links.resolveName(url.slice(WIKI_NAME.length), page)
    : links.resolve(url, page)
}

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkWikiMarkup).freeze()

export function visitWikiReferences(
  markdown: string,
  visit: (node: Image | Link, offset: number) => void
): void {
  if (!markdown.includes('[') && !markdown.includes('<')) {
    return
  }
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
