import { getRemoteRuntimePtyOwner } from '@/runtime/hosted-terminals/identity/remote-runtime-pty-owner'
import type { AgentQuestionAnsweredInferenceRequest } from '../../../../../../shared/agent-status/lifecycle/agent-question-answered-intent'

export function routeQuestionAnsweredInference(
  ptyId: string | null,
  request: AgentQuestionAnsweredInferenceRequest
): Promise<boolean> {
  const owner = ptyId ? getRemoteRuntimePtyOwner(ptyId) : null
  if (!owner) {
    return window.api.agentStatus.inferQuestionAnswered(request)
  }
  return Promise.resolve(false)
}
