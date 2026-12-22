import type { TerminalAgent } from '../../../../shared/agent-status/identity/terminal-agent'
import { isHeldAgentPromptDraft } from '../../../../shared/agent-launch/startup/agent-prompt-injection'
import { readOpenCodeComposerDraft } from '../../../../shared/terminal/input/opencode-composer'
import {
  detectTerminalComposerDraft,
  readTerminalComposerTypedText,
  type TerminalCursorContext
} from '../../../../shared/terminal/input/terminal-composer-draft'
import type { RuntimeVisibleTerminalState } from '../records/runtime-terminal-state-records'

export type DeferredPointerComposerState = 'matched' | 'missing' | 'unreadable'

const OPENCODE_BOX_GUTTER = '┃'

function isInsideOpenCodeComposerBox(context: TerminalCursorContext): boolean {
  const cursorIndex = context.rows.length - 1
  const column = (context.rows[cursorIndex] ?? '').indexOf(OPENCODE_BOX_GUTTER)
  const inBox = (row: string | undefined): boolean =>
    column !== -1 &&
    !!row &&
    row.startsWith(OPENCODE_BOX_GUTTER, column) &&
    !row.slice(0, column).trim()
  if (context.cursorHidden || !inBox(context.rows[cursorIndex])) {
    return false
  }
  let top = cursorIndex
  while (inBox(context.rows[top - 1])) {
    top -= 1
  }
  let below = 0
  while (inBox(context.rowsBelow[below])) {
    below += 1
  }
  const rows = [
    ...context.typedRows.slice(top, cursorIndex + 1),
    ...context.typedRowsBelow.slice(0, below)
  ].map((row) => row.slice(column + OPENCODE_BOX_GUTTER.length).trim())
  const cursorLine = cursorIndex - top
  const spacer = rows.findLastIndex((row) => !row)
  return cursorLine > 0 && !rows[0] && spacer > cursorLine && spacer < rows.length - 1
}

/** Tri-state composer draft from a caught-up cursor context: non-empty text, '' when recognised
 *  empty/placeholder, or null when no known composer is recognised on screen. */
export function readRecognizedAgentComposerDraftFromContext(
  context: TerminalCursorContext | null,
  agent: TerminalAgent | null
): string | null {
  if (!context) {
    return null
  }
  if (agent === 'opencode' || agent === 'opencode2') {
    const draft = readOpenCodeComposerDraft(context)
    if (draft !== null) {
      return draft
    }
    return isInsideOpenCodeComposerBox(context) ? '' : null
  }
  return detectTerminalComposerDraft(context)?.text ?? readTerminalComposerTypedText(context)
}

/** Reads the composer's current draft from a projected screen, preferring cursor context when available. */
export function readAgentComposerDraftFromScreen(
  screen: Pick<RuntimeVisibleTerminalState, 'lines' | 'draft'>,
  context: TerminalCursorContext | null,
  agent: TerminalAgent | null
): string | undefined {
  if (agent === 'opencode' || agent === 'opencode2') {
    return (context && readOpenCodeComposerDraft(context)) ?? undefined
  }
  return screen.draft
}

/** Classifies a deferred pointer on a provider-preferred snapshot (no live cursor context). */
export function verifyDeferredPointerOnProviderScreen(
  screen: Pick<RuntimeVisibleTerminalState, 'lines' | 'draft'> | null,
  pointer: string,
  agent: TerminalAgent | null
): DeferredPointerComposerState {
  if (!screen || !screen.lines.some((line) => line.trim() !== '')) {
    return 'unreadable'
  }
  if (agent === 'opencode' || agent === 'opencode2') {
    return screen.draft && isHeldAgentPromptDraft(screen.draft, pointer, 0)
      ? 'matched'
      : 'unreadable'
  }
  if (agent === 'claude') {
    return isHeldAgentPromptDraft(screen.draft, pointer, 0) ? 'matched' : 'missing'
  }
  return 'matched'
}

/** True when a provider snapshot (without a live whole-screen model) shows a user draft in the composer. */
export function providerVisibleScreenHasComposerDraft(
  screen: Pick<RuntimeVisibleTerminalState, 'lines' | 'draft'> | null,
  allowProjectedDraft: boolean
): boolean {
  if (!screen) {
    return false
  }
  // Why gate projected draft on driving input: screen.draft is non-typed-only and can include a
  // Claude dim suggestion on an untouched reattached pane (#38015).
  return allowProjectedDraft && Boolean(screen.draft)
}
