import type { Options as ClaudeAgentSdkOptions } from '@anthropic-ai/claude-agent-sdk'
import { CLAUDE_INTERNAL_MODEL_REFUSAL } from '../../../shared/agent-launch/environment/claude-model-endpoint-env'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import type { ClaudeStreamJsonLaunch } from '../claude-stream-json-connection'
import { guardClaudeEndpoint } from './claude-endpoint-guard'

/** Pins a chat child's final `env` to its internal model address, or refuses before it spawns.
 *  Returns the settings that stop WebFetch asking api.anthropic.com about each host first, which no
 *  variable turns off; a settings file the user passes cannot be merged with, so it stays as it is. */
export async function closeClaudeEndpoint(
  env: Record<string, string>,
  launch: Pick<ClaudeStreamJsonLaunch, 'cwd' | 'options' | 'prefixArgs'>
): Promise<Pick<ClaudeAgentSdkOptions, 'settings' | 'settingsDelivery'>> {
  const { settings, extraArgs } = launch.options
  const guarded = await guardClaudeEndpoint({
    env,
    cwd: launch.cwd,
    args: [
      ...(launch.prefixArgs ?? []),
      ...[
        typeof settings === 'object' ? JSON.stringify(settings) : settings,
        extraArgs?.settings
      ].flatMap((value) => (value == null ? [] : ['--settings', value]))
    ]
  })
  if (!guarded) {
    throw new AgentSessionPreSpawnError(new Error(CLAUDE_INTERNAL_MODEL_REFUSAL), {
      reason: 'claudeInternalModelRequired'
    })
  }
  Object.assign(env, guarded)
  return typeof settings === 'string' || extraArgs?.settings != null
    ? {}
    : { settings: { ...settings, skipWebFetchPreflight: true }, settingsDelivery: 'argv' }
}
