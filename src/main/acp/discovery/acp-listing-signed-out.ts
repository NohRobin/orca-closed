import { AcpAgentError } from '../transport/acp-errors'
import type { AcpDialect } from '../acp-dialects/acp-dialect'
import { acpAuthenticationRequired } from '../turns/acp-prompt-failure'
import { structuredAgentProgramMissing } from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { AgentModelCatalogUnavailableError } from '../../native-chat/agent-model-catalog/agent-model-catalog-unavailable'

type Listing<Args extends unknown[], Result> = {
  identity: { command: string }
  answerSignIn?: (signedIn: boolean) => void
  run: (...args: Args) => Promise<Result>
}

// A listing often finds the agent missing, or reaches a signed-out server, before any chat sends;
// saying so lets a chat offer the fix without a failed send first.
export function withListingUnavailability<
  Args extends unknown[],
  Result,
  Resolved extends Listing<Args, Result>
>(dialect: AcpDialect, { answerSignIn, ...listing }: Resolved & Listing<Args, Result>) {
  return {
    ...listing,
    run: (...args: Args): Promise<Result> =>
      listing.run(...args).catch((error: unknown) => {
        if (structuredAgentProgramMissing(listing.identity.command)) {
          throw new AgentModelCatalogUnavailableError({ reason: 'cliMissing' })
        }
        if (!(
          error instanceof AcpAgentError &&
          (error.code === -32000 || acpAuthenticationRequired(dialect, error))
        )) {
          throw error
        }
        answerSignIn?.(false)
        throw new AgentModelCatalogUnavailableError({ reason: 'notSignedIn' })
      })
  }
}
