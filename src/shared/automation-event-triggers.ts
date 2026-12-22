import type { Automation } from './automations/automation-definition'
import type { AutomationRun } from './automations/history/automation-run'
import { assertAutomationOnce } from './automation-once'

export const AUTOMATION_EVENT_KINDS = {} as const

export const OWN_EVENT_KINDS = [] as const

export function takesOwnEvents(_trigger: { source: string; event: string }): boolean {
  return false
}

export type AutomationEventSource = never
export type AutomationEventKind = never
export type ConnectorEventSource = never

export function automationEventKind(_source: string, _event: string): AutomationEventKind | null {
  return null
}

export type AutomationConnectorEventTrigger = {
  id: string
  source: never
  event: never
  in?: string[]
  project?: string[]
  textContains?: string
  label?: string
  run?: string
  subject?: string
  from?: string[]
  exceptFrom?: string[]
  onOwnerMessage?: true
  fromOwner?: true
  names?: Record<string, string>
}

export type AutomationWebhookTrigger = {
  id: string
  source: 'webhook'
  event: 'call'
  hookId?: string
}

export type AutomationEventTrigger = AutomationConnectorEventTrigger | AutomationWebhookTrigger

export function isConnectorSource(_source: string): _source is ConnectorEventSource {
  return false
}

export function isConnectorTrigger(
  _trigger: AutomationEventTrigger
): _trigger is AutomationConnectorEventTrigger {
  return false
}

export function isWebhookTrigger(
  trigger: { source: string }
): trigger is AutomationWebhookTrigger {
  return trigger.source === 'webhook'
}

export function automationWebhookTrigger(
  _automation: Pick<Automation, 'on'>
): AutomationWebhookTrigger | null {
  return null
}

export function automationHookId(_automation: Pick<Automation, 'on'>): string | null {
  return null
}

export type AutomationRunWebhookCall = {
  callId: string
  headers?: Record<string, string>
  body?: unknown
}

export type AutomationRunEvent = {
  source: string
  event: string
  key: string
  triggerId: string
  occurredAt: number
  actor?: string
  text?: string
  url?: string
  place?: string
  from?: { id: string; name?: string }
  webhook?: AutomationRunWebhookCall
}

export const THREAD_REPLIES_UNSUPPORTED =
  'Thread replies are not available because external connectors are disabled.'

export const MAX_AUTOMATION_EVENT_TRIGGERS = 20
export const MAX_AUTOMATION_EVENT_TEXT_LENGTH = 4096

export const EVENT_ONLY_SCHEDULE = {
  dtstart: 0,
  rrule: ''
} as const

export function hasAutomationSchedule(automation: Pick<Automation, 'dtstart'>): boolean {
  return automation.dtstart > 0
}

export function webhookIsOnlyStart(
  _automation: Pick<Automation, 'dtstart' | 'on' | 'once'>
): boolean {
  return false
}

export function runHasEvent(run: Pick<AutomationRun, 'event' | 'eventKeys'>, key: string): boolean {
  return run.event?.key === key || (run.eventKeys?.includes(key) ?? false)
}

export function withFoldedEvent<Run extends Pick<AutomationRun, 'event' | 'eventKeys'>>(
  run: Run,
  key: string
): Run {
  if (runHasEvent(run, key)) {
    return run
  }
  const existing = run.eventKeys ?? (run.event ? [run.event.key] : [])
  return { ...run, eventKeys: [...existing, key] }
}

export function assertAutomationEventTriggers(automation: Automation): void {
  if (automation.on?.length) {
    throw new Error('External event triggers are not supported in this build.')
  }
  if (!hasAutomationSchedule(automation) && !automation.once) {
    throw new Error('Automation needs a schedule or a --by time.')
  }
  if (automation.once) {
    assertAutomationOnce(automation)
  }
}
