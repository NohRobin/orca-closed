import type { AgentCliUpdateAgent } from './agent-cli-update'

/** The product the user installed, as its own docs name it; desktop and phone translate from these. */
export const AGENT_CLI_PRODUCT_NAMES: Record<AgentCliUpdateAgent, string> = {
  claude: 'Claude Code',
  opencode: 'OpenCode',
  opencode2: 'OpenCode 2',
}

/** Copilot's full name crowds a list row. */
export const AGENT_CLI_COPILOT_SHORT_PRODUCT_NAME = 'Copilot CLI'
