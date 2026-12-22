import type { StateCreator } from 'zustand'

import type { AppState } from '../../types'

import type { AgentCliUpdateAgent } from '../../../../../shared/agent-launch/installation/agent-cli-update'
import type {
  AgentCliUpdateHost,
  AgentCliUpdateRun
} from '../../../../../shared/agent-launch/installation/agent-cli-update-runs'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type { AgentCliUpdateHost, AgentCliUpdateRun }

export type CheckAgentCliUpdatesOnOpenOptions = {
  agents?: readonly AgentCliUpdateAgent[]
  refreshModelList?: boolean
}

export { agentCliUpdateHostKey, agentCliUpdateHostTarget } from './agent-cli-update-check-scope'

export type AgentCliUpdatesSlice = {
  agentCliUpdates: ReadonlyMap<string, AgentCliUpdateHost>
  checkAgentCliUpdates: (target: RuntimeClientTarget, onFresh?: () => void) => Promise<void>
  followAgentCliAutoUpdate: () => () => void
  recheckAgentCliUpdates: (target: RuntimeClientTarget) => void
  checkAgentCliUpdatesOnOpen: (
    target: RuntimeClientTarget,
    options?: CheckAgentCliUpdatesOnOpenOptions
  ) => Promise<void>
  forgetAgentCliUpdateHosts: (environmentIds: readonly string[]) => void
  clearAgentCliUpdates: () => void
  runAgentCliUpdate: (target: RuntimeClientTarget, agent: AgentCliUpdateAgent) => Promise<boolean>
}

// Preserve the local CLI launch and model controls without polling package registries.
export const createAgentCliUpdatesSlice: StateCreator<
  AppState,
  [],
  [],
  AgentCliUpdatesSlice
> = () => ({
  agentCliUpdates: new Map(),
  checkAgentCliUpdates: async () => {},
  followAgentCliAutoUpdate: () => () => {},
  recheckAgentCliUpdates: () => {},
  checkAgentCliUpdatesOnOpen: async () => {},
  forgetAgentCliUpdateHosts: () => {},
  clearAgentCliUpdates: () => {},
  runAgentCliUpdate: async () => false
})
