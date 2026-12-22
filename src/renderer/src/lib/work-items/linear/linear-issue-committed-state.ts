export function useLinearCommittedState<T>(
  initial: T,
  ..._rest: unknown[]
): { value: T; loading: boolean; error: string | null } {
  return { value: initial, loading: false, error: null }
}

export function useLinearIssueResult<T extends object | null>(
  ..._args: unknown[]
): { data: T | null; loading: boolean; error: string | null } {
  return { data: null, loading: false, error: null }
}
