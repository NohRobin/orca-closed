import type { AutomationEventTrigger } from '../../shared/automation-event-triggers'
import { RuntimeClientError } from '../runtime/connection/types'

export { offeredEvents } from './automation-offered-events'

export function parseAutomationEventTrigger(_raw: string): AutomationEventTrigger {
  throw new RuntimeClientError(
    'invalid_argument',
    'External event triggers (--on) are not supported in this build. Use --trigger for a schedule or --once --by <ISO time> for a one-time reminder.'
  )
}

export function describeAutomationEventTrigger(_trigger: AutomationEventTrigger): string {
  return ''
}

export function formatAutomationEventTrigger(_trigger: AutomationEventTrigger): string {
  return ''
}
