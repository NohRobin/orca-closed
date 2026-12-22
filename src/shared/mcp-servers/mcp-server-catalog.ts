// Closed-network build: no external SaaS MCP server presets; users add custom/internal MCP servers directly.
import type { BotMcpApp } from '../bots/bot-mcp-apps'

export type McpServerCatalogCategory = 'coding' | 'chat' | 'monitoring' | 'docs' | 'more'

export const MCP_SERVER_CATALOG_CATEGORIES: readonly McpServerCatalogCategory[] = [
  'coding',
  'chat',
  'monitoring',
  'docs',
  'more'
]

/** With `headers`, the server takes a token: Add opens Custom server prefilled instead of adding it. */
export type McpServerCatalogEntry = Omit<BotMcpApp, 'category' | 'composio'> & {
  category: McpServerCatalogCategory
  headers?: readonly { key: string; value: string }[]
}

export const MCP_SERVER_CATALOG: readonly McpServerCatalogEntry[] = []
