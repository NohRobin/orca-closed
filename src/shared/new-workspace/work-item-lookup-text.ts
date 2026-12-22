const ITEM_URL_RE = /^https?:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/(?:issues|pulls?)\/\d+(?:\/\S*)?$/i

/** Lookup references may be replaced by an auto-name; deliberate names may not. */
export function isWorkItemLookupText(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) {
    return false
  }
  return ITEM_URL_RE.test(trimmed)
}
