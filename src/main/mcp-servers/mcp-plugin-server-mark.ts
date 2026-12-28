// The mark on a host-list entry that a plugin added; the plugin's sync owns every marked entry.
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { GIT_SOURCE_SERVER_KEY_PREFIX } from '../../shared/git-sources/git-sources'
import type { McpServer } from '../../shared/mcp-servers/mcp-servers'
import { gitSourceMarkOf } from './mcp-git-source-mark'
import { McpServersError } from './mcp-servers-error'

/** Which plugin added an entry, under which of its server names; `unsorted` asks the next sync to
 *  learn again whether Orca signs in to it, after a check that couldn't reach the address. */
const PluginMarkSchema = lazyZodSchema(() =>
  z.object({
    key: z.string(),
    server: z.string(),
    name: z.string(),
    unsorted: z.literal(true).optional()
  })
)
export type PluginMark = z.infer<typeof PluginMarkSchema>

export const pluginMarkOf = (extras: Record<string, unknown>): PluginMark | null =>
  PluginMarkSchema.safeParse(extras.plugin).data ?? null

/** The row's `plugin`, on an entry a plugin or a team repository added: clients show both read-only. */
export function pluginViewOf(extras: Record<string, unknown>): Pick<McpServer, 'plugin'> {
  const mark = pluginMarkOf(extras)
  const git = gitSourceMarkOf(extras)
  return mark
    ? { plugin: { key: mark.key, name: mark.name } }
    : git
      ? { plugin: { key: `${GIT_SOURCE_SERVER_KEY_PREFIX}${git.source}`, name: git.name } }
      : {}
}

/** Refuses an edit or removal of a plugin's or a team repository's entry: only its switches change in the list. */
export function assertNotFromPlugin(extras: Record<string, unknown>): void {
  const mark = pluginMarkOf(extras) ?? gitSourceMarkOf(extras)
  if (mark) {
    throw new McpServersError(
      'mcp_server_from_plugin',
      `${mark.name} adds this server, so only its agents and workspaces change here.`
    )
  }
}
