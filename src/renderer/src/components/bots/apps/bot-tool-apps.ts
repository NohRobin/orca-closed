// The apps a bot has as tools: the ones Add to <bot> lists (BOT_MCP_APPS) and the ones added by URL.
import type { BotOwnTool, BotToolProblem } from '../../../../../shared/bot-tools'
import type { BotMcpApp } from '../../../../../shared/bots/bot-mcp-apps'
import type { BotToolsView } from '../bot-tool-checks'

export type BotToolApp = {
  tool: BotOwnTool
  app: BotMcpApp | null
  problem: BotToolProblem | undefined
}

const NO_APPS: BotToolApp[] = []

export function botToolApps(view: BotToolsView): BotToolApp[] {
  if (view.status !== 'ready' || !('own' in view.tools)) {
    return NO_APPS
  }
  return view.tools.own
    .filter((tool) => tool.remote)
    .map((tool) => ({
      tool,
      app: null,
      problem: view.problems[tool.name]
    }))
}
