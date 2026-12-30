// Which earlier replies a settled turn keeps beside its answer: an agent often gives the real
// answer, runs one more tool, then signs off in a line, and the answer must not fold behind that.

import type { NativeChatTurnFoldRow } from './native-chat-turn-fold'

/** Columns of a drawn line; Hangul, kana and CJK take two. */
const LINE_COLUMNS = 100
/** Progress notes run to three lines or so. */
const LONG_REPLY_LINES = 6
/** A reply this long needn't be twice the closing one; the other limits still apply. */
const ALWAYS_LONG_LINES = 20
/** About a screen of a turn that explains each step at length. */
const MAX_KEPT_REPLIES = 3
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff01-\uff60]/g

/** Roughly how many lines Markdown draws, so lists, tables and code count by row. */
export function nativeChatReplyLines(markdown: string): number {
  let lines = 0
  for (const line of markdown.split('\n')) {
    const text = line.trim()
    lines += Math.ceil((text.length + (text.match(WIDE)?.length ?? 0)) / LINE_COLUMNS)
  }
  return lines
}

/** Of the replies before a closing one, those to keep beside it, given each one's lines: long, at
 *  least twice the closing (a real conclusion stands for its steps) or `ALWAYS_LONG_LINES`, half
 *  the longest of them or more, and among the last `MAX_KEPT_REPLIES` such. */
function longRepliesBeside(
  closingLines: number,
  replies: readonly { index: number; lines: number }[]
): number[] {
  const needed = Math.min(Math.max(LONG_REPLY_LINES, closingLines * 2), ALWAYS_LONG_LINES)
  const longest = Math.max(0, ...replies.map(({ lines }) => lines))
  return replies
    .filter(({ lines }) => lines >= needed && lines * 2 >= longest)
    .slice(-MAX_KEPT_REPLIES)
    .map(({ index }) => index)
}

/** Long replies a turn's later, shorter answer would otherwise fold. A bot chat has its own rule for reports. */
export function nativeChatLongRepliesBeforeAnswers(
  rows: readonly NativeChatTurnFoldRow[],
  answers: ReadonlySet<number>
): number[] {
  const kept: number[] = []
  const earlier = new Map<string, { index: number; lines: number }[]>()
  for (const [index, row] of rows.entries()) {
    if (row.turnKey === undefined) {
      continue
    }
    const replies = earlier.get(row.turnKey)
    const reply = { index, lines: row.proseLines }
    if (answers.has(index)) {
      kept.push(...longRepliesBeside(reply.lines, replies ?? []))
      earlier.delete(row.turnKey)
    } else if (row.replyEnd && !row.botReply) {
      if (replies) {
        replies.push(reply)
      } else {
        earlier.set(row.turnKey, [reply])
      }
    }
  }
  return kept
}
