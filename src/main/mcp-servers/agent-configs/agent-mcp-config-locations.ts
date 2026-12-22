// Where each agent keeps its own MCP servers on this host, and how each file spells them.
import { join } from 'node:path'
import type { AgentMcpConfigDialect } from '../../../shared/mcp/agent-mcp-config-entry'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { resolveClaudeGlobalConfigFileAsync } from '../../claude/configuration/claude-folder-trust-file-async'
import { readUserClaudeConfigDir } from '../../claude-accounts/profiles/claude-profile-paths'

/** The agents whose own MCP config Orca reads, in the order merged rows name them. */
export const MCP_CONFIG_AGENTS = ['claude', 'opencode'] as const
export type McpConfigAgent = (typeof MCP_CONFIG_AGENTS)[number]

export type AgentMcpConfigLocation = {
  agent: McpConfigAgent
  path: string
  /** A repo's own file is shared with the team, so Orca never moves servers out of it. */
  scope: 'user' | 'project'
}

export type AgentMcpConfigContext = {
  homeDir: string
  env: NodeJS.ProcessEnv
  platform: NodeJS.Platform
  /** `env` is one session's launch environment, not Orca's own. */
  forLaunch?: boolean
}

const envDir = (env: NodeJS.ProcessEnv, name: string): string | undefined =>
  env[name]?.trim() || undefined

const xdgConfigHome = (context: AgentMcpConfigContext): string =>
  envDir(context.env, 'XDG_CONFIG_HOME') ?? join(context.homeDir, '.config')

/** Claude's global config file for `configDir` (its default when undefined), as Claude picks it. */
export async function claudeGlobalConfigFile(
  context: AgentMcpConfigContext,
  configDir: string | undefined
): Promise<string> {
  return resolveClaudeGlobalConfigFileAsync({
    env: {
      CLAUDE_CONFIG_DIR: configDir,
      CLAUDE_CODE_CUSTOM_OAUTH_URL: readEnvironmentVariable(
        context.env,
        'CLAUDE_CODE_CUSTOM_OAUTH_URL',
        context.platform
      )
    },
    homeDir: context.homeDir,
    style: context.platform === 'win32' ? 'win32' : 'posix'
  })
}

async function userFiles(agent: McpConfigAgent, context: AgentMcpConfigContext): Promise<string[]> {
  const { env } = context
  switch (agent) {
    case 'claude':
      // A config dir Orca injected for a managed account is not the user's own.
      return [await claudeGlobalConfigFile(context, readUserClaudeConfigDir(env, context.platform))]
    case 'opencode': {
      const dir = envDir(env, 'OPENCODE_CONFIG_DIR') ?? join(xdgConfigHome(context), 'opencode')
      const explicit = envDir(env, 'OPENCODE_CONFIG')
      return [
        join(dir, 'opencode.json'),
        join(dir, 'opencode.jsonc'),
        ...(explicit ? [explicit] : [])
      ]
    }
  }
}

function projectFiles(agent: McpConfigAgent, projectPath: string): string[] {
  switch (agent) {
    case 'claude':
      return [join(projectPath, '.mcp.json')]
    case 'opencode':
      return ['opencode.json', 'opencode.jsonc'].flatMap((name) => [
        join(projectPath, name),
        join(projectPath, '.opencode', name)
      ])
  }
}

/** The agent's files in `projectPath`'s repo only. */
export function agentMcpProjectConfigLocations(
  agent: McpConfigAgent,
  projectPath: string
): AgentMcpConfigLocation[] {
  return projectFiles(agent, projectPath).map((path) => ({
    agent,
    path,
    scope: 'project' as const
  }))
}

/** The agent's user files, plus its files in `projectPath`'s repo when one is given. */
export async function agentMcpConfigLocations(
  agent: McpConfigAgent,
  context: AgentMcpConfigContext,
  projectPath?: string
): Promise<AgentMcpConfigLocation[]> {
  return [
    ...(await userFiles(agent, context)).map((path) => ({
      agent,
      path,
      scope: 'user' as const
    })),
    ...(projectPath ? agentMcpProjectConfigLocations(agent, projectPath) : [])
  ]
}

export type AgentMcpServerBlock = {
  /** The key path of the object holding the servers, by name. */
  path: string[]
  dialect: AgentMcpConfigDialect
  /** Claude's per-project (local scope) servers in its user file. */
  projectPath?: string
  /** Names the agent keeps switched off here (Claude's `/mcp disable` list). */
  disabledNames?: ReadonlySet<string>
}

const nameSet = (value: unknown): Set<string> =>
  new Set(Array.isArray(value) ? value.filter((name) => typeof name === 'string') : [])

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null
}

/** Where in a parsed file the servers sit; Claude's user file holds one block per project too. */
export function agentMcpServerBlocks(
  location: AgentMcpConfigLocation,
  parsed: Record<string, unknown>,
  skipProject: (projectPath: string) => boolean
): AgentMcpServerBlock[] {
  switch (location.agent) {
    case 'claude': {
      const user: AgentMcpServerBlock = { path: ['mcpServers'], dialect: 'mcp-json' }
      if (location.scope === 'project') {
        return [user]
      }
      const projects = record(parsed.projects) ?? {}
      const blocks = Object.keys(projects)
        .filter((projectPath) => !skipProject(projectPath))
        .map((projectPath) => {
          const project = record(projects[projectPath])
          return {
            path: ['projects', projectPath, 'mcpServers'],
            dialect: 'mcp-json' as const,
            projectPath,
            disabledNames: nameSet(project?.disabledMcpServers)
          }
        })
      return [user, ...blocks]
    }
    case 'opencode': {
      // 2.x nests servers under `mcp.servers`; 1.x keys them straight under `mcp`, where a 1.x
      // server named "servers" still carries its own `type`.
      const servers = record(record(parsed.mcp)?.servers)
      return servers && typeof servers.type !== 'string'
        ? [{ path: ['mcp', 'servers'], dialect: 'opencode-v2' }]
        : [{ path: ['mcp'], dialect: 'opencode-v1' }]
    }
  }
}
