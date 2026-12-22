import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { AgentCliUpdateAgent } from '../../../../shared/agent-launch/installation/agent-cli-update'
import { AGENT_CLI_PRODUCT_NAMES as NAMES } from '../../../../shared/agent-launch/installation/agent-cli-product-names'

/** The product the user installed, as its own docs name it; `short` fits a list row. */
export function agentCliProductName(
  agent: AgentCliUpdateAgent,
  t: Translate = translate,
  _length: 'full' | 'short' = 'full'
): string {
  switch (agent) {
    case 'claude':
      return t('agentCliUpdate.claudeProduct', NAMES.claude)
    case 'opencode':
      return t('agentCliUpdate.opencodeProduct', NAMES.opencode)
    case 'opencode2':
      return t('agentCliUpdate.opencode2Product', NAMES.opencode2)
  }
}
