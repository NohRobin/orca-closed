import type { GitWikiListed } from '../../../../../shared/git-sources/git-wiki'
import { wikiTitleParts, type WikiPageRef } from '../wiki-place'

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

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' })

const folderKey = (id: string, parts: readonly string[]): string => `${id}:${parts.join('/')}`

function newFolder(id: string, parts: readonly string[]): Folder {
  const node = { key: folderKey(id, parts), label: parts.at(-1) ?? '', children: [] }
  return { node, folders: new Map(), pages: [] }
}

function sortedNodes(folder: Folder, root: boolean): WikiTreeNode[] {
  const rank = (node: WikiTreeNode): number =>
    root && node.label.toLowerCase() === 'home' ? 0 : node.children.length > 0 ? 1 : 2
  return [...folder.folders.values()]
    .flatMap((child): WikiTreeNode[] => {
      const children = sortedNodes(child, false)
      const [first, ...others] = child.pages.toSorted((a, b) => (a.path < b.path ? -1 : 1))
      const hint = others.length > 0 ? { hint: first?.path } : {}
      return [
        { ...child.node, ...(first ? { page: first } : {}), ...hint, children },
        // Files such as `a-b.md` and `a b.md` have one title; each keeps a row, told apart by file.
        ...others.map((page) => ({
          key: `${child.node.key}:${page.path}`,
          label: child.node.label,
          page,
          hint: page.path,
          children: []
        }))
      ]
    })
    .toSorted((a, b) => rank(a) - rank(b) || collator.compare(a.label, b.label))
}

function wikiNodes({ id, pages }: GitWikiListed): WikiTreeNode[] {
  const root = newFolder(id, [])
  for (const page of pages) {
    const parts = wikiTitleParts(page.title)
    let folder = root
    for (const [depth, part] of parts.entries()) {
      const next = folder.folders.get(part) ?? newFolder(id, parts.slice(0, depth + 1))
      folder.folders.set(part, next)
      folder = next
    }
    folder.pages.push({ id, ...page })
  }
  return sortedNodes(root, true)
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
    ...(names.indexOf(wiki.name) === names.lastIndexOf(wiki.name)
      ? {}
      : { hint: URL.parse(wiki.url)?.host ?? wiki.url }),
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
