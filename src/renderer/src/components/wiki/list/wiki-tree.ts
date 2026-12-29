import type { GitWikiListed } from '../../../../../shared/git-sources/git-wiki'
import { wikiHomeName } from '../../../../../shared/git-sources/wiki-links'
import { wikiPageName, wikiTitleParts, type WikiPageRef } from '../wiki-place'

export type WikiTreeNode = {
  key: string
  label: string
  /** Absent for a folder that has no page of its own. */
  page?: WikiPageRef
  /** What tells this row from another with the same label. */
  hint?: string
  children: WikiTreeNode[]
}

export type WikiTreeRow = { node: WikiTreeNode; depth: number; open: boolean }

type Folder = { node: WikiTreeNode; folders: Map<string, Folder>; pages: WikiPageRef[] }

const README = /^readme$/i
const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })

const folderKey = (id: string, parts: readonly string[]): string => `${id}:${parts.join('/')}`

function newFolder(id: string, parts: readonly string[]): Folder {
  const node = { key: folderKey(id, parts), label: parts.at(-1) ?? '', children: [] }
  return { node, folders: new Map(), pages: [] }
}

/** A page with others below it keeps its folder's name; any other shows its own heading. */
function pageNode(node: WikiTreeNode, page: WikiPageRef | undefined): WikiTreeNode {
  return page
    ? { ...node, page, ...(node.children.length > 0 ? {} : { label: wikiPageName(page) }) }
    : node
}

const readmeFirst = ({ title }: WikiPageRef): number =>
  README.test(wikiTitleParts(title).at(-1)!) ? 0 : 1

/** `home` is the name of the page to list first. */
function sortedNodes(folder: Folder, home?: string): WikiTreeNode[] {
  const rank = ({ node }: { node: WikiTreeNode }, name: string): number =>
    name.toLowerCase() === home ? 0 : node.children.length > 0 ? 1 : 2
  const nodes = [...folder.folders.values()]
    .flatMap((child) => {
      const name = child.node.label
      const children = sortedNodes(child)
      const [first, ...others] = child.pages.toSorted(
        (a, b) => readmeFirst(a) - readmeFirst(b) || (a.path < b.path ? -1 : 1)
      )
      return [
        { name, node: pageNode({ ...child.node, children }, first) },
        // Files such as `a-b.md` and `a b.md` have one title; each keeps a row.
        ...others.map((page) => ({
          name,
          node: pageNode({ ...child.node, key: `${child.node.key}:${page.path}` }, page)
        }))
      ]
    })
    // By file name, so pages named to stand together or in order still do.
    .toSorted((a, b) => rank(a, a.name) - rank(b, b.name) || collator.compare(a.name, b.name))
  const labels = nodes.map(({ node }) => node.label)
  return nodes.map(({ name, node }) => {
    if (!node.page || labels.indexOf(node.label) === labels.lastIndexOf(node.label)) {
      return node
    }
    return { ...node, hint: node.label === name ? node.page.path : name }
  })
}

function wikiNodes(wiki: GitWikiListed): WikiTreeNode[] {
  const { id, pages, docs } = wiki
  const root = newFolder(id, [])
  for (const page of pages) {
    const names = wikiTitleParts(page.title)
    // A folder's README is what its row opens.
    const parts =
      docs && names.length > 1 && README.test(names.at(-1)!) ? names.slice(0, -1) : names
    let folder = root
    for (const [depth, part] of parts.entries()) {
      const next = folder.folders.get(part) ?? newFolder(id, parts.slice(0, depth + 1))
      folder.folders.set(part, next)
      folder = next
    }
    folder.pages.push({ id, ...page })
  }
  return sortedNodes(root, wikiHomeName(wiki))
}

/** Tells wikis of one name apart: a repository's folder and branch, or the server. */
function wikiHint({ url, docs }: GitWikiListed): string {
  return docs
    ? [docs.folder, docs.revision.name].filter(Boolean).join(' · ')
    : (URL.parse(url)?.host ?? url)
}

/** One wiki shows its pages alone; more than one each get a folder. */
export function wikiTree(wikis: readonly GitWikiListed[]): WikiTreeNode[] {
  if (wikis.length === 1) {
    return wikiNodes(wikis[0]!)
  }
  const names = wikis.map(({ name }) => name)
  return wikis.map((wiki) => ({
    key: folderKey(wiki.id, []),
    label: wiki.name,
    ...(names.indexOf(wiki.name) === names.lastIndexOf(wiki.name) ? {} : { hint: wikiHint(wiki) }),
    children: wikiNodes(wiki)
  }))
}

/** The folders around a page, for opening them. */
export function wikiFolderKeys({ id, title }: WikiPageRef): string[] {
  const parts = wikiTitleParts(title)
  return parts.map((_, depth) => folderKey(id, parts.slice(0, depth)))
}

export function wikiTreeRows(
  nodes: readonly WikiTreeNode[],
  openFolders: ReadonlySet<string>,
  depth = 0
): WikiTreeRow[] {
  return nodes.flatMap((node) => {
    const open = node.children.length > 0 && openFolders.has(node.key)
    return [
      { node, depth, open },
      ...(open ? wikiTreeRows(node.children, openFolders, depth + 1) : [])
    ]
  })
}
