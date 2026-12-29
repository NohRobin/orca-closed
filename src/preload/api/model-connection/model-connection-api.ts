import type {
  ModelConnectionAgent,
  ModelConnectionProgress,
  ModelConnectionResult
} from '../../../shared/model-connection/model-connection-check'

export type ModelConnectionApi = {
  check: (args: {
    agent: ModelConnectionAgent
    requestId: string
  }) => Promise<ModelConnectionResult>
  cancel: (requestId: string) => Promise<void>
  onStep: (callback: (progress: ModelConnectionProgress) => void) => () => void
}
