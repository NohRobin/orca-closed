import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen } from 'lucide-react'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isSameWikiPlace, type WikiPageRef, type WikiPlace } from '../wiki-place'
import { wikiTreeRows, type WikiTreeNode, type WikiTreeRow } from './wiki-tree'

const ROW_HEIGHT_PX = 32
const INDENT_PX = 16

const rowKey = ({ node }: WikiTreeRow): string => node.key

export function WikiTree({
  nodes,
  current,
  openFolders,
  onToggleFolder,
  onOpenPage,
  onLeaveTop
}: {
  nodes: readonly WikiTreeNode[]
  current: WikiPlace | null
  openFolders: ReadonlySet<string>
  onToggleFolder: (key: string) => void
  onOpenPage: (page: WikiPageRef) => void
  /** Up from the first row goes back to the search field. */
  onLeaveTop: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const rows = useMemo(() => wikiTreeRows(nodes, openFolders), [nodes, openFolders])
  const currentKey = rows.find(({ node }) => node.page && isSameWikiPlace(node.page, current))?.node
    .key
  const [visited, setVisited] = useState<{ key: string; currentKey: string | undefined }>()
  const moving = useRef(false)
  // The one row Tab stops at: the last visited while it's shown, else the open page's.
  const tabKey =
    visited &&
    visited.currentKey === currentKey &&
    rows.some(({ node }) => node.key === visited.key)
      ? visited.key
      : (currentKey ?? rows[0]?.node.key)

  const rowElement = useCallback(
    (key: string | undefined): HTMLElement | null =>
      key === undefined
        ? null
        : (scroller?.querySelector(`[data-wiki-row="${CSS.escape(key)}"]`) ?? null),
    [scroller]
  )
  useLayoutEffect(() => {
    if (moving.current) {
      moving.current = false
      rowElement(tabKey)?.focus()
    }
  }, [rowElement, tabKey])
  useLayoutEffect(() => {
    rowElement(currentKey)?.scrollIntoView({ block: 'nearest' })
  }, [currentKey, rowElement])

  const moveTo = (key: string | undefined): void => {
    if (key !== undefined && key !== tabKey) {
      moving.current = true
      setVisited({ key, currentKey })
    }
  }
  const handleKeyDown = (event: React.KeyboardEvent): void => {
    const index = rows.findIndex(({ node }) => node.key === tabKey)
    const row = rows[index]
    if (!row || event.metaKey || event.ctrlKey || event.altKey) {
      return
    }
    const folder = row.node.children.length > 0
    const actions: Record<string, () => void> = {
      ArrowDown: () => moveTo(rows[index + 1]?.node.key),
      ArrowUp: () => (index === 0 ? onLeaveTop() : moveTo(rows[index - 1]?.node.key)),
      Home: () => moveTo(rows[0]?.node.key),
      End: () => moveTo(rows.at(-1)?.node.key),
      ArrowRight: () =>
        folder && !row.open
          ? onToggleFolder(row.node.key)
          : folder && moveTo(rows[index + 1]?.node.key),
      ArrowLeft: () =>
        row.open
          ? onToggleFolder(row.node.key)
          : moveTo(rows.slice(0, index).findLast(({ depth }) => depth < row.depth)?.node.key),
      Enter: () => activate(row.node),
      ' ': () => activate(row.node)
    }
    const action = actions[event.key]
    if (action) {
      event.preventDefault()
      action()
    }
  }
  const activate = (node: WikiTreeNode): void =>
    node.page ? onOpenPage(node.page) : onToggleFolder(node.key)

  const renderRow = (row: WikiTreeRow): React.ReactNode => {
    const { node, depth, open } = row
    const folder = node.children.length > 0
    const active = node.key === currentKey
    const FolderIcon = open ? FolderOpen : Folder
    const Icon = folder ? FolderIcon : FileText
    const Chevron = open ? ChevronDown : ChevronRight
    return (
      <div key={node.key} className="px-2">
        <div
          role="treeitem"
          data-wiki-row={node.key}
          tabIndex={node.key === tabKey ? 0 : -1}
          aria-level={depth + 1}
          aria-expanded={folder ? open : undefined}
          aria-current={active ? 'page' : undefined}
          title={
            (node.page?.path ?? node.hint)
              ? `${node.label} (${node.page?.path ?? node.hint})`
              : node.label
          }
          onFocus={() => setVisited({ key: node.key, currentKey })}
          // Focusing on press would scroll a half-shown row away before the click lands.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true })
            activate(node)
          }}
          className={cn(
            'flex h-8 cursor-pointer items-center gap-1.5 rounded-md pr-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-worktree-sidebar-ring',
            active
              ? 'bg-worktree-sidebar-accent font-medium text-worktree-sidebar-accent-foreground'
              : 'text-worktree-sidebar-foreground/80 hover:bg-worktree-sidebar-accent/70 hover:text-worktree-sidebar-foreground'
          )}
          style={{ paddingLeft: 4 + depth * INDENT_PX }}
        >
          <span
            aria-hidden
            className="flex h-full w-4 shrink-0 items-center justify-center text-muted-foreground"
            onClick={
              folder
                ? (event) => {
                    event.stopPropagation()
                    onToggleFolder(node.key)
                  }
                : undefined
            }
          >
            {folder ? <Chevron className="size-3.5" /> : null}
          </span>
          <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{node.label}</span>
          {node.hint ? (
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {node.hint}
            </span>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div
      ref={setScroller}
      role="tree"
      aria-label={t('wiki.list.label', 'Wiki pages')}
      onKeyDown={handleKeyDown}
      className="min-h-0 flex-1 overflow-y-auto worktree-sidebar-scrollbar"
    >
      <VirtualizedList
        rows={rows}
        getRowKey={rowKey}
        renderRow={renderRow}
        scrollElement={scroller}
        estimateRowHeightPx={ROW_HEIGHT_PX}
        activeRowKey={tabKey}
        revealActiveRowOnKeyChangeOnly
        fixedRowHeight
      />
    </div>
  )
}
