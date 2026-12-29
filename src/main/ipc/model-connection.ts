import { ipcMain } from 'electron'
import type { Store } from '../persistence/loading-store/store'
import {
  MODEL_CONNECTION_AGENTS,
  MODEL_CONNECTION_STEP_TIMEOUT_MS,
  type ModelConnectionAgent,
  type ModelConnectionProgress,
  type ModelConnectionResult
} from '../../shared/model-connection/model-connection-check'
import {
  processEnvWithoutAgentSession,
  stripInheritedAgentSessionEnv
} from '../../shared/agent-launch/startup/parent-agent-session-env'
import { overlayEnvironmentVariables } from '../../shared/shell/launch/environment-overlay'
import { generationTimeLimitSeconds } from '../../shared/source-control/ai/generation/generation-time-limit'
import { structuredAgentSettingsEnv } from '../runtime/agent-session/environment/structured-agent-launch-env'
import { applyClaudeEnvPatch } from '../claude-accounts/runtime-auth/environment'
import type { CommitMessageAgentEnvironmentResolvers } from '../text-generation/execution/commit-message-agent-environment'
import { abortWhenRendererGone } from './renderer-requests/renderer-lifetime-abort'

const running = new Map<string, AbortController>()

/** The login-shell environment, with the chosen Claude account on top, that chats start with. */
async function hostAgentEnv(
  agent: ModelConnectionAgent,
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined
): Promise<NodeJS.ProcessEnv> {
  const env: Record<string, string> = {}
  const base = (await resolvers?.resolveBaseEnvironment?.()) ?? processEnvWithoutAgentSession()
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  stripInheritedAgentSessionEnv(env)
  const account =
    agent === 'claude' ? await resolvers?.prepareForClaudeLaunch?.({ runtime: 'host' }) : undefined
  return account ? applyClaudeEnvPatch(env, account.envPatch) : env
}

async function runCheck(
  agent: ModelConnectionAgent,
  store: Store,
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined,
  signal: AbortSignal,
  onStep: (step: ModelConnectionProgress['step']) => void
): Promise<ModelConnectionResult> {
  const settings = store.getSettings()
  onStep('address')
  const [{ checkModelConnection }, base] = await Promise.all([
    import('../model-connection-check/model-connection-check'),
    hostAgentEnv(agent, resolvers)
  ])
  const limitSeconds = generationTimeLimitSeconds(
    settings.sourceControlAi?.generationTimeLimitSeconds
  )
  return checkModelConnection({
    agent,
    env: overlayEnvironmentVariables<string | undefined>(
      base,
      structuredAgentSettingsEnv(agent, settings),
      process.platform
    ),
    commandOverride: settings.agentCmdOverrides?.[agent],
    signal,
    onStep,
    stepTimeoutMs: Math.max(MODEL_CONNECTION_STEP_TIMEOUT_MS, limitSeconds * 1_000)
  })
}

export function registerModelConnectionHandlers(
  store: Store,
  resolvers?: CommitMessageAgentEnvironmentResolvers
): void {
  ipcMain.handle(
    'modelConnection:check',
    async (
      event,
      args: { agent: ModelConnectionAgent; requestId: string }
    ): Promise<ModelConnectionResult> => {
      const agent = MODEL_CONNECTION_AGENTS.find((known) => known === args?.agent)
      const requestId = args?.requestId
      if (!agent || typeof requestId !== 'string' || running.has(requestId)) {
        throw new Error('Invalid model connection check request')
      }
      const canceled = new AbortController()
      const renderer = abortWhenRendererGone(event.sender)
      running.set(requestId, canceled)
      const signal = AbortSignal.any([canceled.signal, renderer.signal])
      try {
        return await runCheck(agent, store, resolvers, signal, (step) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send('modelConnection:step', { requestId, step })
          }
        })
      } finally {
        running.delete(requestId)
        renderer.dispose()
      }
    }
  )
  ipcMain.handle('modelConnection:cancel', (_event, requestId: unknown) => {
    if (typeof requestId === 'string') {
      running.get(requestId)?.abort()
    }
  })
}
