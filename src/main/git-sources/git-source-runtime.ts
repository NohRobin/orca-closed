import { agentOwnMcpConfig } from '../mcp-servers/agent-own-mcp-server-names'
import type { GitSourceSkillRuntime } from './git-source-skills'
import type { GitSourceRuntime } from './git-sources-service'

export const gitSourceRuntimeOf = (skills: GitSourceSkillRuntime): GitSourceRuntime => ({
  skills,
  agentMcpServerNames: async () => {
    const configs = await Promise.all(
      ['claude', 'opencode'].map((agent) => agentOwnMcpConfig(agent, process.env, null))
    )
    return new Set(
      configs.flatMap(({ names, orcaOwned }) => names.filter((name) => !orcaOwned.has(name)))
    )
  }
})
