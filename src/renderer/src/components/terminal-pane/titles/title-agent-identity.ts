import { titleHasAnyLegacyAgentName } from '../../../../../shared/agent-status/title/agent-name-token-match'

export function titleHasExplicitAgentIdentity(title: string): boolean {
  if (!title) {
    return false
  }
  return titleHasAnyLegacyAgentName(title)
}
