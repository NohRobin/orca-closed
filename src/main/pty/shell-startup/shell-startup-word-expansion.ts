// Escapes and unquoted whitespace fall back to whole-value unquoting.
const SHELL_WORD_SEGMENT = /'[^']*'|"[^"\\]*"|[^'"\s\\]+/gy

export function expandShellWord(value: string, home: string): string {
  const trimmed = value.trim()
  const segments = trimmed.match(SHELL_WORD_SEGMENT) ?? []
  if (segments.length < 2 || segments.join('') !== trimmed) {
    const { text, quoted } = unquoteShellValue(trimmed)
    // Single quotes preserve HOME/tilde literally.
    return quoted === "'" ? text : expandHome(text, home)
  }
  // Adjacent quoted and bare parts form one word, e.g. "$HOME"/.config.
  return segments
    .map((segment, index) => {
      if (segment.startsWith("'")) {
        return segment.slice(1, -1)
      }
      if (segment.startsWith('"')) {
        return expandHomeVariable(segment.slice(1, -1), home)
      }
      // Tilde expands only at the start of an unquoted word.
      return index === 0 ? expandHome(segment, home) : expandHomeVariable(segment, home)
    })
    .join('')
}

function unquoteShellValue(value: string): { text: string; quoted: '"' | "'" | null } {
  const trimmed = value.trim()
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return { text: trimmed.slice(1, -1), quoted: '"' }
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return { text: trimmed.slice(1, -1), quoted: "'" }
    }
  }
  return { text: trimmed, quoted: null }
}

export function stripTrailingComment(value: string): string {
  // Preserve quoted hashes and hashes within words; only unquoted word-boundary # starts a comment.
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble
    } else if (ch === '#' && !inSingle && !inDouble) {
      const prev = value[i - 1]
      if (prev === undefined || prev === ' ' || prev === '\t') {
        return value.slice(0, i).trimEnd()
      }
    }
  }
  return value
}

function expandHome(value: string, home: string): string {
  return expandHomeVariable(value.replace(/^~(?=$|\/)/, home), home)
}

function expandHomeVariable(value: string, home: string): string {
  // Expand HOME only at its boundary, never inside HOMER/HOMEPATH/HOME_DIR.
  return value.replace(/\$\{HOME\}/g, home).replace(/\$HOME(?![A-Za-z0-9_])/g, home)
}
