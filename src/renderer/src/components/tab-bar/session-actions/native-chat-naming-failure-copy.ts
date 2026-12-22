import { translate } from '@/i18n/i18n'
import { CHAT_NAMING_FAILURE_COPY as EN } from '../../../../../shared/text-generation/chat-naming-failure-copy'
import type { AgentSessionNamingError } from '../../../../../shared/agent-session/agent-session-wire'

const COPY = {
  noName: () => translate('tabHoverCard.namingFailure.errors.noName', EN.noName),
  chatNameEmptyAfterSanitization: () =>
    translate(
      'tabHoverCard.namingFailure.errors.chatNameEmptyAfterSanitization',
      EN.chatNameEmptyAfterSanitization
    ),
  agentNotRun: () => translate('tabHoverCard.namingFailure.errors.agentNotRun', EN.agentNotRun),
  noAgentAvailable: () =>
    translate('tabHoverCard.namingFailure.errors.noAgentAvailable', EN.noAgentAvailable)
}

function isChatNamingFailureCode(code: unknown): code is keyof typeof COPY {
  return typeof code === 'string' && Object.hasOwn(COPY, code)
}

/** Uncoded (agent output, older host) or unknown codes show the host's English message. */
export function nativeChatNamingErrorText(error: AgentSessionNamingError): string {
  return isChatNamingFailureCode(error.messageCode) ? COPY[error.messageCode]() : error.message
}
