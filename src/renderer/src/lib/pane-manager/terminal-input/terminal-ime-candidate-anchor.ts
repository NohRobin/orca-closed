import type { Terminal } from '@xterm/xterm'

type ImeAnchorCellMetrics = {
  cellWidth: number
  cellHeight: number
  cols: number
  rows: number
}

type ImeAnchorStyleProperty = 'top' | 'left'

/** Keep the OS candidate window aligned with the xterm cursor during composition. */
export function installTerminalImeCandidateAnchor(terminal: Terminal): (() => void) | null {
  if (!terminal.element || !terminal.textarea) {
    return null
  }
  const screenElement = terminal.element.querySelector<HTMLElement>('.xterm-screen')
  const textarea = terminal.textarea
  let metrics: ImeAnchorCellMetrics | null = null
  const measureCells = (): ImeAnchorCellMetrics | null => {
    if (!screenElement) {
      return null
    }
    const rect = screenElement.getBoundingClientRect()
    const cellWidth = rect.width / terminal.cols
    const cellHeight = rect.height / terminal.rows
    if (!(cellWidth > 0) || !(cellHeight > 0)) {
      return null
    }
    return { cellWidth, cellHeight, cols: terminal.cols, rows: terminal.rows }
  }

  // xterm rewrites these between events; compare live inline styles (CSSOM only) to avoid needless layout invalidation.
  const writeStyle = (
    element: HTMLElement,
    property: ImeAnchorStyleProperty,
    value: string
  ): void => {
    if (element.style[property] !== value) {
      element.style[property] = value
    }
  }

  // Match xterm’s patched preedit-width clamp or this later listener would undo its onRender/composition correction until another render. Use xterm’s live inline width to avoid layout.
  const anchorLeft = (column: number, cells: ImeAnchorCellMetrics): number => {
    const cursorLeft = column * cells.cellWidth
    const width = Number.parseFloat(textarea.style.width)
    if (!Number.isFinite(width)) {
      return cursorLeft
    }
    return Math.max(0, Math.min(cursorLeft, cells.cols * cells.cellWidth - width))
  }

  const handler = (event: Event): void => {
    if (!screenElement) {
      return
    }
    // Measure once per composition to pick up zoom/font changes without layout on every update or render.
    const staleMetrics =
      !metrics || metrics.cols !== terminal.cols || metrics.rows !== terminal.rows
    if (event?.type === 'compositionstart') {
      metrics = measureCells()
    } else if (staleMetrics) {
      metrics = measureCells()
    }
    const cells = metrics
    if (!cells) {
      return
    }
    const buffer = terminal.buffer.active
    const column = Math.min(buffer.cursorX, terminal.cols - 1)
    writeStyle(textarea, 'top', `${buffer.cursorY * cells.cellHeight}px`)
    writeStyle(textarea, 'left', `${anchorLeft(column, cells)}px`)
  }

  const element = terminal.element
  element.addEventListener('compositionstart', handler)
  element.addEventListener('compositionupdate', handler)
  return () => {
    element.removeEventListener('compositionstart', handler)
    element.removeEventListener('compositionupdate', handler)
  }
}
