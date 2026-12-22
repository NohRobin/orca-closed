import type { AutomationEventSource, AutomationEventTrigger } from './automation-event-triggers'
import type { Automation } from './automations/automation-definition'
import type { Bot } from './bot-types'

export type BotConnectors = Pick<Bot, 'name'> & {
  webhooks?: boolean
  cloudSignedOut?: boolean
  signInServer?: string | null
}

type EventRule = Pick<AutomationEventTrigger, 'source' | 'event'>

export function botEventSources(_bot: BotConnectors): AutomationEventSource[] {
  return []
}

export function unheardEventTriggers<Rule extends EventRule>(
  _bot: BotConnectors,
  triggers: readonly Rule[]
): Rule[] {
  return [...triggers]
}

export function cloudEventRules<Rule extends EventRule>(
  _triggers: readonly Rule[]
): Rule[] {
  return []
}

export function signedOutTriggerOptionsNote(_bot: BotConnectors): string {
  return ''
}

export function botEventTriggerRefusal(
  _bot: BotConnectors,
  triggers: readonly EventRule[]
): string | null {
  return triggers.length > 0 ? 'External event triggers are not supported in this build.' : null
}

export function wontFireNote(_bot: BotConnectors, triggers: readonly EventRule[]): string | null {
  return triggers.length > 0 ? 'External event triggers are not supported in this build.' : null
}

export function automationUnheardSources<B extends BotConnectors & Pick<Bot, 'id'>>(
  _automation: Pick<Automation, 'bot' | 'on'>,
  _bots: readonly B[]
): AutomationEventSource[] {
  return []
}
