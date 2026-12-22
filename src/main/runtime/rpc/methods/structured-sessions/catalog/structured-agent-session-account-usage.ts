import {
  supportsSessionAccountUsage,
  type AgentSessionAccountUsage
} from '../../../../../../shared/agent-session/lifecycle/accounts/agent-session-account-usage'
import type { AgentSessionRecord } from '../../../../../../shared/agent-session/lifecycle/agent-session-record'
import { readClaudeAccountUsage } from './claude-session-account-usage'
import { defineMethod, type RpcContext } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'
import { OptionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'

type Request = {
  host: Awaited<ReturnType<typeof requireInstalledStructuredHost>>
  record: AgentSessionRecord
  runtime: RpcContext['runtime']
}
export type SessionAccountUsageReader = (
  request: Request & { signal: AbortSignal }
) => Promise<AgentSessionAccountUsage>

const READERS: Partial<Record<string, SessionAccountUsageReader>> = {
  claude: readClaudeAccountUsage
}

export async function readSessionAccountUsage(request: Request): Promise<AgentSessionAccountUsage> {
  const reader = READERS[request.record.provider]
  if (!reader) {
    return { status: 'failed' }
  }
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      reader({ ...request, signal: abort.signal }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort.abort()
          reject(new Error('Account usage timed out'))
        }, 40_000)
      })
    ])
  } catch {
    return { status: 'failed' }
  } finally {
    clearTimeout(timer)
  }
}

export const STRUCTURED_AGENT_SESSION_ACCOUNT_USAGE_METHODS = [
  defineMethod({
    name: 'agentSession.accountUsage',
    permission: 'workspace',
    share: 'not-shared',
    params: OptionsParams,
    handler: async ({ sessionId }, ctx): Promise<AgentSessionAccountUsage> => {
      const host = await requireInstalledStructuredHost(ctx, sessionId)
      const saved = host.deps.store.getRecord(sessionId)
      if (!saved || !supportsSessionAccountUsage(saved)) {
        return { status: 'failed' }
      }
      return readSessionAccountUsage({ record: saved, host, runtime: ctx.runtime })
    }
  })
]
