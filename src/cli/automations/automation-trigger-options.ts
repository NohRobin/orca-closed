import type { AutomationEventSource } from '../../shared/automation-event-triggers'
import type { BotConnectors } from '../../shared/bot-event-sources'
import { RuntimeClientError } from '../runtime/connection/types'

export function offeredEventSources(
  _only?: AutomationEventSource,
  _bot?: BotConnectors
): readonly AutomationEventSource[] {
  return []
}

export function formatAutomationTriggerOptions(
  _only?: AutomationEventSource,
  _bot?: BotConnectors
): string {
  return 'External event triggers are not enabled in this build. Use `--trigger` for a schedule, or `--once --by <ISO time>` for a one-time reminder.'
}

export function parseAutomationEventSource(
  raw: string | undefined
): AutomationEventSource | undefined {
  if (raw === undefined) {
    return undefined
  }
  throw new RuntimeClientError(
    'invalid_argument',
    `Unknown trigger source "${raw}". External event triggers are not enabled in this build.`
  )
}
