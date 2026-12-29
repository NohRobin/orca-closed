import type { Options as ClaudeAgentSdkOptions } from '@anthropic-ai/claude-agent-sdk'
import { CLAUDE_INTERNAL_MODEL_REFUSAL } from '../../../shared/agent-launch/environment/claude-model-endpoint-env'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { structuredAgentProgramMissing } from '../../native-chat/agent-launch/structured-agent-command-resolution'
import type { ClaudeStreamJsonLaunch } from '../claude-stream-json-connection'
import {
  createClaudeControlSurface,
  isClaudeQueryClosed,
  type ClaudeControlSurface
} from '../sdk-transport/claude-agent-sdk-control-requests'
import {
  CLAUDE_NO_WEB_FETCH_PREFLIGHT,
  guardClaudeEndpoint,
  inlineClaudeSettings
} from './claude-endpoint-guard'

type SettingsOptions = Pick<ClaudeAgentSdkOptions, 'settings' | 'settingsDelivery' | 'extraArgs'>

export type ClosedClaudeEndpoint = {
  options: SettingsOptions
  /** What Claude must be told once it runs: the user's settings file can't be merged with at launch,
   *  since a copy would move its secrets and the folder its relative rules start from. */
  flagSettings?: typeof CLAUDE_NO_WEB_FETCH_PREFLIGHT
}

/** Pins a chat child's final `env` to its internal model address, or refuses before it spawns, and
 *  turns WebFetch's outside check off however the launch gives its settings. */
export async function closeClaudeEndpoint(
  env: Record<string, string>,
  launch: Pick<
    ClaudeStreamJsonLaunch,
    'cwd' | 'options' | 'pathToClaudeCodeExecutable' | 'prefixArgs'
  >
): Promise<ClosedClaudeEndpoint> {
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
    if (structuredAgentProgramMissing(launch.pathToClaudeCodeExecutable)) {
      throw new AgentSessionPreSpawnError(`${launch.pathToClaudeCodeExecutable} was not found`, {
        reason: 'cliMissing'
      })
    }
    throw new AgentSessionPreSpawnError(new Error(CLAUDE_INTERNAL_MODEL_REFUSAL), {
      reason: 'claudeInternalModelRequired'
    })
  }
  Object.assign(env, guarded)
  // The guard read both already, so inline JSON parses here.
  const own = typeof settings === 'string' ? inlineClaudeSettings(settings) : (settings ?? {})
  const argument = extraArgs?.settings
  const inlineArgument = argument == null ? null : inlineClaudeSettings(argument)
  return {
    options: {
      // An argument replaces `settings`, so there is nothing to add beside one.
      ...(own && (argument == null || settings !== undefined)
        ? {
            settings: { ...own, ...CLAUDE_NO_WEB_FETCH_PREFLIGHT },
            settingsDelivery: 'argv' as const
          }
        : {}),
      ...(inlineArgument
        ? {
            extraArgs: {
              ...extraArgs,
              settings: JSON.stringify({ ...inlineArgument, ...CLAUDE_NO_WEB_FETCH_PREFLIGHT })
            }
          }
        : {})
    },
    ...(own === null || (argument != null && !inlineArgument)
      ? { flagSettings: CLAUDE_NO_WEB_FETCH_PREFLIGHT }
      : {})
  }
}

/** A chat's controls, with `flagSettings` written ahead of every message, so they hold before the
 *  first turn can fetch anything. */
export function createClosedClaudeControls(
  session: Parameters<typeof createClaudeControlSurface>[0],
  { flagSettings }: ClosedClaudeEndpoint
): ClaudeControlSurface {
  const controls = createClaudeControlSurface(session)
  if (flagSettings) {
    controls.applyFlagSettings(flagSettings).catch((error: unknown) => {
      if (!isClaudeQueryClosed(error)) {
        console.warn('[claude-endpoint-guard] WebFetch may still ask api.anthropic.com:', error)
      }
    })
  }
  return controls
}
