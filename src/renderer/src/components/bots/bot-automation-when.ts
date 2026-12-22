import { formatUiAutomationScheduleDescriptor } from '../automations/details/automation-schedule-label'

import { botAutomationWhenParts } from '../../../../shared/bots/bot-automation-when'

import type { BotAutomationFacts } from '../../../../shared/bots/bot-automation-rows'

export function botAutomationWhen(automation: BotAutomationFacts): string {
  return botAutomationWhenParts(automation)
    .flatMap((part) =>
      part.kind === 'schedule' ? [formatUiAutomationScheduleDescriptor(part.schedule)] : []
    )
    .join(' · ')
}
