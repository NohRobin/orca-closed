import type { BotWakingPlace } from '../../../../../bots/bot-request-asker'
import type { OrcaRuntimeService } from '../../../../orca-runtime'
import type { AutomationRunMessage } from '../../../../../../shared/automations/automation-run-message'

export function automationPlace(
  _runtime: OrcaRuntimeService,
  _sessionId: string,
  _recorded: AutomationRunMessage | undefined,
  _answers: { source: string; externalId: string } | null
): BotWakingPlace | null {
  return null
}
