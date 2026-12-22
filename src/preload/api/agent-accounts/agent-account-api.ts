import type {
  ClaudeAccountSelectionChange,
  ClaudeHostRunningSessionsMove,
  ClaudeRateLimitAccountsState
} from '../../../shared/agent-accounts/managed-account-types'
import type { ClaudeHostSelectionChange } from '../../../shared/agent-accounts/claude/claude-pane-account-folder'

export type ClaudeAccountsApi = {
  list: () => Promise<ClaudeRateLimitAccountsState>
  add: (args?: {
    runtime?: 'host' | 'wsl'
    wslDistro?: string | null
    /** Copy the sign-in link instead of opening the default browser. */
    copyLink?: boolean
  }) => Promise<ClaudeRateLimitAccountsState>
  cancelPendingLogin: () => Promise<boolean>
  reauthenticate: (args: {
    accountId: string
    copyLink?: boolean
  }) => Promise<ClaudeRateLimitAccountsState>
  /** The pending sign-in's link once Claude hands it over; null if it ends without one. */
  waitForSignInLink: () => Promise<string | null>
  remove: (args: { accountId: string }) => Promise<ClaudeRateLimitAccountsState>
  rename: (args: {
    accountId: string
    displayName: string | null
  }) => Promise<ClaudeRateLimitAccountsState>
  select: (args: {
    accountId: string | null
    runtime?: 'host' | 'wsl'
    wslDistro?: string | null
  }) => Promise<ClaudeRateLimitAccountsState>
  /** This desktop's host moves the running Claude terminals its window doesn't hold. */
  moveUnheldRunningSessions?: (args: {
    change: ClaudeHostSelectionChange
    heldPtyIds: string[]
  }) => Promise<ClaudeHostRunningSessionsMove | undefined>
  onSelectedElsewhere?: (callback: (change: ClaudeAccountSelectionChange) => void) => () => void
}
