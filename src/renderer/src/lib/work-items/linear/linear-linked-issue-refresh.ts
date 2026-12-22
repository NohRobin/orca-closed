export function refreshDefaultLinkedLinearIssue(_event: unknown): void {}

export function registerLinearLinkedIssueRefresh(_unsubs: (() => void)[]): {
  handle: (...args: unknown[]) => void
} {
  return { handle: () => {} }
}
