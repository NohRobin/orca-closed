import type { AgentHookEventPayload } from '../listener-event'

export function retainLeadTimestamp<T extends AgentHookEventPayload>(
  incoming: T,
  previous?: AgentHookEventPayload
): T {
  const lead = incoming.payload.mainAgent
  const prior = previous?.payload.mainAgent
  if (
    !lead ||
    !prior ||
    incoming.payload.agentType !== previous?.payload.agentType ||
    lead.state !== prior.state ||
    lead.outcome !== prior.outcome ||
    lead.stateStartedAt === prior.stateStartedAt
  ) {
    return incoming
  }
  const mainAgent = { ...lead, stateStartedAt: prior.stateStartedAt }
  return { ...incoming, payload: { ...incoming.payload, mainAgent } }
}
