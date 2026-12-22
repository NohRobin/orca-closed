import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

export type TerminalGpuAccelerationMode = GlobalSettings['terminalGpuAcceleration']

/** Content compatibility gate only; PaneManager also enforces user mode, WebGL availability and context-loss containment. */
export type RendererPolicyDecision = {
  gpuEnabled: boolean
  reason: 'user-setting' | 'capability' | 'context-loss' | 'agent-compatibility'
  confidence: 'authoritative' | 'fallback'
}

export type ResolvePaneRendererPolicyInput = {
  rawTitle: string | null
  ownerAgentType: AgentType | null | undefined
  userGpuMode: TerminalGpuAccelerationMode
  /** Set when the pane cannot obtain a WebGL context at all. */
  webglUnavailable?: boolean
  /** Set when the pane is inside GPU crash/context-loss containment. */
  inContextLossContainment?: boolean
}

export function resolvePaneRendererPolicy(
  input: ResolvePaneRendererPolicyInput
): RendererPolicyDecision {
  const { userGpuMode } = input

  if (userGpuMode === 'off') {
    // Off already forces DOM downstream; keep the content gate accurate for a later mode change.
    return {
      gpuEnabled: true,
      reason: 'user-setting',
      confidence: 'authoritative'
    }
  }

  if (input.inContextLossContainment) {
    return { gpuEnabled: false, reason: 'context-loss', confidence: 'authoritative' }
  }
  if (input.webglUnavailable) {
    return { gpuEnabled: false, reason: 'capability', confidence: 'authoritative' }
  }

  if (userGpuMode === 'on') {
    return { gpuEnabled: true, reason: 'user-setting', confidence: 'authoritative' }
  }

  return { gpuEnabled: true, reason: 'capability', confidence: 'authoritative' }
}
