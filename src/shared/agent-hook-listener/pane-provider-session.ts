import type { AgentHookSource } from './transport/agent-hook-relay'
import {
  readClaudeLiveEffort,
  readClaudeLivePermissionMode
} from '../agent-session/lifecycle/resume/provider-session-live-settings'
import {
  extractAgentProviderSession,
  readPathFromKeys,
  type AgentProviderSessionMetadata
} from '../agent-session/lifecycle/agent-session-resume'
import type { HookListenerState } from './listener-state'
import type { AgentHookEventPayload } from './listener-event'

/** The provider session a hook names for its pane; child agents' hooks never name their own. */
export function readPaneProviderSession(
  state: HookListenerState,
  source: AgentHookSource,
  paneKey: string,
  hookPayload: Record<string, unknown>
): AgentProviderSessionMetadata | null {
  const providerSession = extractAgentProviderSession(source, hookPayload)
  if (!providerSession) {
    return null
  }
  const continued = continuedProviderSession(
    state,
    source,
    paneKey,
    providerSession.id,
    hookPayload
  )
  const cwd = readAgentCwd(source, hookPayload, continued)
  const effort =
    source === 'claude' ? readClaudeLiveEffort(hookPayload, continued?.effort) : undefined
  const permissionMode =
    source === 'claude'
      ? readClaudeLivePermissionMode(hookPayload, continued?.permissionMode)
      : undefined
  return {
    ...providerSession,
    ...(cwd ? { cwd } : {}),
    ...(effort ? { effort } : {}),
    ...(permissionMode ? { permissionMode } : {})
  }
}

/** The pane's previous session when this hook continues it; /clear and compact restart Claude in the same process. */
function continuedProviderSession(
  state: HookListenerState,
  source: AgentHookSource,
  paneKey: string,
  sessionId: string,
  hookPayload: Record<string, unknown>
): AgentProviderSessionMetadata | undefined {
  const previous = state.lastStatusByPaneKey.get(paneKey)
  const continues =
    previous?.providerSession?.id === sessionId ||
    (source === 'claude' &&
      hookPayload.hook_event_name === 'SessionStart' &&
      (hookPayload.source === 'clear' || hookPayload.source === 'compact'))
  // Launch seeds and terminal status rows carry Claude's session without a hook `source`.
  const sameAgent =
    previous?.source === source || (source === 'claude' && previous?.source === undefined)
  return sameAgent && continues ? previous?.providerSession : undefined
}

/** The folder the pane's agent started in. Only Claude hooks are known to report it. */
function readAgentCwd(
  source: AgentHookSource,
  hookPayload: Record<string, unknown>,
  continued: AgentProviderSessionMetadata | undefined
): string | undefined {
  if (source !== 'claude') {
    return undefined
  }
  const reported = readPathFromKeys(hookPayload, ['cwd'])
  // Only SessionStart names Claude's launch folder; later hooks follow its Bash tool's `cd`.
  if (hookPayload.hook_event_name !== 'SessionStart') {
    return continued?.cwd
  }
  // A new process runs where it reports, even when its launch seed recorded another folder.
  return hookPayload.source === 'startup' || hookPayload.source === 'resume'
    ? (reported ?? continued?.cwd)
    : (continued?.cwd ?? reported)
}

export function retainHookRootContext(
  incoming: AgentHookEventPayload,
  previous: AgentHookEventPayload | undefined,
  sameTerminalOwner: boolean
): AgentHookEventPayload {
  // Claude reports its model only on SessionStart; OSC rows and post-restart hooks keep the saved one.
  const modelSource =
    incoming.payload.agentType === 'claude' &&
    sameTerminalOwner &&
    previous?.payload.agentType === 'claude'
      ? previous
      : undefined
  const model = incoming.payload.model ? undefined : modelSource?.payload.model
  return model ? { ...incoming, payload: { ...incoming.payload, model } } : incoming
}
