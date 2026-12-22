import type { AutomationEventSource } from '../../shared/automation-event-triggers'
import type { BotConnectors } from '../../shared/bot-event-sources'

export function offeredEvents(
  _source: AutomationEventSource,
  _bot?: BotConnectors
): readonly string[] {
  return []
}
