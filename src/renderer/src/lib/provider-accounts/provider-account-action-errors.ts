import {
  CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE,
  CLAUDE_CLI_NOT_FOUND_MESSAGE,
  CLAUDE_SIGN_IN_FAILED_MESSAGE
} from '../../../../shared/agent-accounts/claude/claude-sign-in-link'
import { translate } from '@/i18n/i18n'
import { readIpcErrorMessage } from '@/runtime/errors/ipc-error'

export function getClaudeAccountErrorDescription(error: unknown): string {
  const message = String((error as Error)?.message ?? error)
    .replace(/^Error occurred in handler for 'claudeAccounts:[^']+':\s*/i, '')
    .replace(/^Error invoking remote method 'claudeAccounts:[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
  if (message === CLAUDE_CLI_NOT_FOUND_MESSAGE) {
    return translate(
      'auto.components.settings.accountsPaneActionErrors.claudeCliNotFound',
      'Claude Code CLI not found. Install Claude Code and make sure `{{command}}` is on your {{pathVariable}} (restart Orca if you just installed it), then try again.',
      { command: 'claude', pathVariable: 'PATH' }
    )
  }
  return message && message !== CLAUDE_SIGN_IN_FAILED_MESSAGE
    ? message
    : translate(
        'auto.components.settings.accountsPaneActionErrors.claudeSignInFailed',
        'Claude sign-in failed. Please try again.'
      )
}

/** Onboarding keeps its compact IPC text; only the missing-CLI message takes the localized copy. */
export function getClaudeOnboardingSignInErrorDescription(error: unknown): string | undefined {
  const message = readIpcErrorMessage(error)
  return message === CLAUDE_CLI_NOT_FOUND_MESSAGE
    ? getClaudeAccountErrorDescription(message)
    : message
}

export function isClaudeAccountCancellation(error: unknown): boolean {
  return getClaudeAccountErrorDescription(error).toLowerCase() === 'claude sign-in was cancelled.'
}

/** A select refused because the account's folder holds no usable login. */
export function isClaudeAccountNeedsSignIn(error: unknown): boolean {
  return getClaudeAccountErrorDescription(error) === CLAUDE_ACCOUNT_NEEDS_SIGN_IN_MESSAGE
}
