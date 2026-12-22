import { translate } from '@/i18n/i18n'
import type { BotSessionActivityRow } from '../../../../shared/bots/bot-activity-model'

/** What an Activity row is called: a worker's task or a run's automation. */
export function botActivityRowTitle(row: BotSessionActivityRow): string {
  switch (row.kind) {
    case 'worker':
      return row.title || translate('bots.activity.worker', 'Worker')
    case 'run':
      return row.automationName
  }
}
