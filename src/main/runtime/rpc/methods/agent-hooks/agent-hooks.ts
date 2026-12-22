import { isAgentStatusHooksEnabled } from '../../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { getManagedAgentHookStatuses } from '../../../../agent-hooks/installation/managed-agent-hook-controls'
import { mergeManagedAgentHookReport } from '../../../../agent-hooks/installation/managed-agent-hook-status-report'
import { isClaudeSideloadingRefused } from '../../../../claude/configuration/claude-sideload-policy'
import { getManagedHostAgentHookStatusReader } from '../../../hosts/management/managed-host-agent-hook-status-registry'
import { defineMethod } from '../../core'

export const AGENT_HOOK_METHODS = [
  defineMethod({
    name: 'agentHooks.getClaudeSideloadPolicy',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, { runtime }) => {
      const configDir = runtime.requireStore().getSettings().agentDefaultEnv
        ?.claude?.CLAUDE_CONFIG_DIR
      const blocked = await isClaudeSideloadingRefused({ configDir })
      return { blocked }
    }
  }),
  defineMethod({
    name: 'agentHooks.status',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, { runtime, clientKind }) => {
      const settings = runtime.requireStore().getSettings()
      // Only local callers aggregate this desktop's managed SSH hosts; remote callers inspect this host alone.
      const [liveStatuses, managedHosts] = await Promise.all([
        getManagedAgentHookStatuses(),
        clientKind === undefined
          ? (getManagedHostAgentHookStatusReader()?.().catch(() => []) ?? Promise.resolve([]))
          : Promise.resolve([])
      ])
      return {
        enabled: isAgentStatusHooksEnabled(settings),
        statuses: mergeManagedAgentHookReport(liveStatuses, settings),
        ...(managedHosts.length > 0 ? { managedHosts } : {})
      }
    }
  })
]
