import { prefixRpcMethodGroup, type LazyRpcMethodGroup } from '../lazy-rpc-method-group'

// The sidebar reads these inventories before any bot is used.
const inventory = prefixRpcMethodGroup(
  ['bots.groups.'],
  async () => {
    const [bots, groups, sessions] = await Promise.all([
      import('./bots-list'),
      import('./bot-groups'),
      import('./mcp-stale-sessions')
    ])
    return [bots.BOT_LIST_METHOD, ...groups.BOT_GROUP_METHODS, sessions.MCP_STALE_SESSIONS_METHOD]
  },
  { exactNames: ['bots.list', 'mcpServers.sessions.stale'] }
)

export const LAZY_INTEGRATION_RPC_METHOD_GROUPS: readonly LazyRpcMethodGroup[] = [
  inventory,
  prefixRpcMethodGroup(
    ['bots.', 'botShare.', 'sharedBots.', 'mcpServers.'],
    async () => {
      const { BOT_RPC_METHODS } = await import('./bot-rpc-methods')
      return BOT_RPC_METHODS.filter((method) => !inventory.matches(method.name))
    },
    { exactNames: ['worktree.releaseBotHome'] }
  ),
  prefixRpcMethodGroup(
    ['gitSources.'],
    async () => (await import('./git-sources')).GIT_SOURCE_METHODS
  ),
  prefixRpcMethodGroup(
    ['emulator.'],
    async () => (await import('./emulator/emulator')).EMULATOR_METHODS
  ),
  prefixRpcMethodGroup(['speech.'], async () => (await import('./speech/speech')).SPEECH_METHODS),
  prefixRpcMethodGroup(
    ['gitea.'],
    async () => (await import('./source-control/gitea')).GITEA_METHODS
  ),
  prefixRpcMethodGroup(
    ['hostedReview.'],
    async () => (await import('./source-control/reviews/hosted-review')).HOSTED_REVIEW_METHODS
  ),
  prefixRpcMethodGroup(
    ['computer.'],
    async () => (await import('./computer/computer')).COMPUTER_METHODS
  ),
  prefixRpcMethodGroup(['automation.', 'runtime.automaticWork.'], async () => {
    const [{ AUTOMATION_METHODS }, { AUTOMATIC_WORK_METHODS }] = await Promise.all([
      import('./automations/automations'),
      import('./automations/automatic-work')
    ])
    return [...AUTOMATION_METHODS, ...AUTOMATIC_WORK_METHODS]
  }),
  prefixRpcMethodGroup(
    ['artifacts.'],
    async () => (await import('./artifacts/artifacts')).ARTIFACT_METHODS
  ),
  prefixRpcMethodGroup(['skills.'], async () => (await import('./skills/skills')).SKILL_METHODS),
  prefixRpcMethodGroup(
    ['linkPreview.'],
    async () => (await import('./link-preview/link-preview')).LINK_PREVIEW_METHODS
  ),
  prefixRpcMethodGroup(
    ['diagnostics.'],
    async () => (await import('./host-management/diagnostics')).DIAGNOSTICS_METHODS
  ),
  prefixRpcMethodGroup(
    ['managedServer.'],
    async () => (await import('./host-management/managed-server')).MANAGED_SERVER_METHODS
  )
]
