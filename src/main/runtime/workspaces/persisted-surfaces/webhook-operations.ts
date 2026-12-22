import { OrcaRuntimeWithOrchestrationDatabaseBinding } from './orchestration-database-binding'

export abstract class OrcaRuntimeWithWebhookOperations extends OrcaRuntimeWithOrchestrationDatabaseBinding {
  /** A serve or orcad host (session-window-graph.ts), whose signed-out copy names it. */
  abstract servesWithoutWindow: () => boolean

  getWebhooks(): null {
    return null
  }
}
