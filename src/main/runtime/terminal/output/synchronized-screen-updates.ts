const SYNC_FRAME_END = '\x1b[?2026l'
const SYNC_FRAME_END_SEAM_CHARS = SYNC_FRAME_END.length - 1

/** Splits output after each synchronized-output frame, so a screen read sees every finished frame. */
export function splitSynchronizedScreenUpdates(data: string, pendingEscape: string): string[] {
  if (data.length === 0) {
    return []
  }
  if (
    !data.includes(SYNC_FRAME_END) &&
    (pendingEscape.length === 0 ||
      !(
        (pendingEscape.length <= SYNC_FRAME_END_SEAM_CHARS
          ? pendingEscape
          : pendingEscape.slice(-SYNC_FRAME_END_SEAM_CHARS)) +
        data.slice(0, SYNC_FRAME_END_SEAM_CHARS)
      ).includes(SYNC_FRAME_END))
  ) {
    return [data]
  }
  const input = pendingEscape + data
  const chunks: string[] = []
  let start = 0
  // oxlint-disable-next-line no-control-regex -- Terminal protocol delimiters contain ESC and BEL.
  for (const match of input.matchAll(/\x1b\[\?2026l/g)) {
    const end = match.index + match[0].length - pendingEscape.length
    if (end > start) {
      chunks.push(data.slice(start, end))
    }
    start = Math.max(start, end)
  }
  if (start < data.length) {
    chunks.push(data.slice(start))
  }
  return chunks
}
