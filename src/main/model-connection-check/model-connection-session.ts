import type {
  SpawnedSourceControlAgentProcess,
  SpawnSourceControlAgent
} from '../text-generation/source-control-text-generation-types'

export type ConnectionSessionInput = {
  binary: string
  prefixArgs: readonly string[]
  env: NodeJS.ProcessEnv
  /** Removed when the check ends. */
  ownFolder: string
  /** Inside `ownFolder`: holds only the sample file, and is all the agent may read. */
  workFolder: string
  spawn: SpawnSourceControlAgent
  stop: (child: SpawnedSourceControlAgentProcess) => Promise<void>
}

/** One agent whose model addresses passed the internal address guard. */
export type ConnectionSession = {
  urls: readonly string[]
  ask: (prompt: string, options: { readsFiles: boolean; signal: AbortSignal }) => Promise<string>
}
