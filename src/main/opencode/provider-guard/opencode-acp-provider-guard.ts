import { OPENCODE_INTERNAL_MODEL_REFUSAL } from '../../../shared/agent-launch/choices/opencode-model-refusals'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { guardOpenCodeProviders } from './opencode-provider-guard'

/** Closes external providers for a chat, model listing or text task that runs over ACP. */
export async function guardOpenCodeAcpEnvironment(input: {
  env: Readonly<Record<string, string>>
  directory: string
  homePath?: string
  requireModel: boolean
}): Promise<Record<string, string>> {
  const guard = await guardOpenCodeProviders({
    env: input.env,
    directory: input.directory,
    homePath: input.homePath
  })
  if (input.requireModel && guard.allowed.length === 0) {
    throw new AgentSessionPreSpawnError(new Error(OPENCODE_INTERNAL_MODEL_REFUSAL), {
      reason: 'openCodeInternalModelRequired'
    })
  }
  return guard.env
}
