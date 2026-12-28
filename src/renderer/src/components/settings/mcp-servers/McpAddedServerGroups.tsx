import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'
import { GIT_SOURCE_SERVER_KEY_PREFIX } from '../../../../../shared/git-sources/git-sources'
import { SettingsGroup, SettingsGroupScrollRows } from '../section-layout/SettingsGroup'

const isFromRepository = (server: McpServerView): boolean =>
  server.plugin?.key.startsWith(GIT_SOURCE_SERVER_KEY_PREFIX) === true

/** The servers team repositories and plugins added, a group for each. */
export function McpAddedServerGroups({
  servers,
  row
}: {
  servers: readonly McpServerView[]
  row: (server: McpServerView, line: string) => React.JSX.Element
}): React.JSX.Element {
  const t = useTranslate()
  const groups = [
    {
      title: t('settings.mcpServers.fromRepositories', 'From team repositories'),
      servers: servers.filter(isFromRepository)
    },
    {
      title: t('settings.mcpServers.fromPlugins', 'From plugins'),
      servers: servers.filter((server) => !isFromRepository(server))
    }
  ]
  return (
    <>
      {groups.map(({ title, servers: shown }) =>
        shown.length > 0 ? (
          <SettingsGroup key={title} title={title}>
            <SettingsGroupScrollRows preserveRowState rowCount={shown.length} label={title}>
              {shown.map((server) => row(server, server.plugin?.name ?? ''))}
            </SettingsGroupScrollRows>
          </SettingsGroup>
        ) : null
      )}
    </>
  )
}
