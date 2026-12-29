import {
  OpenCodeTextTaskError,
  runOwnedOpenCodeTextTask
} from '../opencode/text-tasks/opencode-owned-text-task'
import { guardOpenCodeProviders } from '../opencode/provider-guard/opencode-provider-guard'
import { ModelConnectionError, modelConnectionProblemFrom } from './model-connection-problem'
import type { ConnectionSession, ConnectionSessionInput } from './model-connection-session'

export async function openOpenCodeConnection(
  input: ConnectionSessionInput
): Promise<ConnectionSession> {
  const guard = await guardOpenCodeProviders({ env: input.env, directory: input.workFolder })
  if (guard.allowed.length === 0) {
    throw new ModelConnectionError(
      Object.keys(guard.blocked).length > 0 ? 'addressBlocked' : 'addressMissing'
    )
  }
  const chosen = guard.model?.split('/')[0]
  if (chosen && chosen in guard.blocked) {
    throw new ModelConnectionError('addressBlocked')
  }
  const provider = chosen && guard.addresses[chosen] ? chosen : guard.allowed[0]!
  return {
    urls: [...new Set(guard.addresses[provider])],
    ask: async (prompt, { readsFiles, signal }) => {
      let failure: unknown
      try {
        return await runOwnedOpenCodeTextTask({
          binary: input.binary,
          prefixArgs: input.prefixArgs,
          cwd: input.workFolder,
          env: input.env,
          prompt,
          runArgs: [],
          fileAccess: readsFiles ? 'folder' : 'none',
          onSessionFailure: (detail) => {
            failure = detail
          },
          signal,
          spawn: input.spawn,
          stop: input.stop
        })
      } catch (error) {
        signal.throwIfAborted()
        if (!(error instanceof OpenCodeTextTaskError)) {
          throw error
        }
        if (error.stage === 'no-internal-model') {
          throw new ModelConnectionError('addressBlocked')
        }
        throw new ModelConnectionError(
          failure !== undefined
            ? modelConnectionProblemFrom(failure)
            : error.stage === 'startup'
              ? 'cliFailed'
              : 'unknown'
        )
      }
    }
  }
}
