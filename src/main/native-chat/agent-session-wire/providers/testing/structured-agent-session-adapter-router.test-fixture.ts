import { acpLaunchSpecFor } from '../../../../acp/launch/acp-launch-registry'
import { acpStructuredAgentDefinition } from '../../../../acp/session/acp-structured-agent-definitions'
import { CLAUDE_STRUCTURED_AGENT } from '../../../../claude/structured/claude-structured-agent-definition'
import type { StructuredAgentSessionAdapter } from '../structured-agent-session-adapter'
import { StructuredAgentSessionAdapterRouter } from '../structured-agent-session-adapter-router'
import type {
  DirectoryAccountAgentDefinition,
  StructuredAgentDefinition
} from '../structured-agent-definition'
import { CODEX_STRUCTURED_HANDLE_NAMESPACE } from '../../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { StructuredAgentRegistry } from '../structured-agent-registry'

/** A second, thread-based agent whose handle the attach wire still carries. */
export const CODEX_STRUCTURED_AGENT: DirectoryAccountAgentDefinition = {
  agent: 'codex',
  handleTransport: CODEX_STRUCTURED_HANDLE_NAMESPACE.transport,
  accountHomeVariable: 'CODEX_HOME',
  instructionsEachStart: false,
  capabilities: {
    rewind: true,
    fork: 'checkpoint',
    compact: true,
    mcpServers: true,
    threadGoal: true,
    contextUsage: true,
    imagePrompts: true,
    steering: 'inject',
    approvalEnforcement: 'provider'
  },
  restingOptions: {
    acceptsKey: (key) =>
      ['model', 'effort', 'personality', 'serviceTier', 'interactionMode'].includes(key),
    fallbackModels: () => null,
    effortDefaultsToModel: false
  }
}

const OPENCODE_STRUCTURED_AGENT = acpStructuredAgentDefinition(acpLaunchSpecFor('opencode')!)

// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the registry reads only the optional methods a declaration needs; this double has none, so its agents declare none.
const NO_METHODS = {} as StructuredAgentSessionAdapter

function declaringNothing(definition: StructuredAgentDefinition): StructuredAgentDefinition {
  return {
    ...definition,
    capabilities: {
      rewind: false,
      compact: false,
      threadGoal: false,
      contextUsage: false,
      imagePrompts: false,
      steering: definition.capabilities.steering,
      approvalEnforcement: definition.capabilities.approvalEnforcement
    },
    restingOptions: {
      acceptsKey: () => false,
      fallbackModels: () => null,
      effortDefaultsToModel: false
    }
  }
}

export function structuredAgentsDeclaringNothing(
  definitions: readonly StructuredAgentDefinition[]
): StructuredAgentRegistry {
  return new StructuredAgentRegistry(
    definitions.map((definition) => ({
      definition: declaringNothing(definition),
      adapter: NO_METHODS
    }))
  )
}

export const NO_STRUCTURED_AGENTS = structuredAgentsDeclaringNothing([
  CLAUDE_STRUCTURED_AGENT,
  CODEX_STRUCTURED_AGENT,
  OPENCODE_STRUCTURED_AGENT
])

/** Declare only each double’s implemented capabilities. */
export function claudeAndOpenCodeAgents(
  adapters:
    | { claude: StructuredAgentSessionAdapter; codex: StructuredAgentSessionAdapter }
    | StructuredAgentSessionAdapter = NO_METHODS
): StructuredAgentRegistry {
  const { claude, codex } = 'claude' in adapters ? adapters : { claude: adapters, codex: adapters }
  return new StructuredAgentRegistry([
    { definition: implementedBy(CLAUDE_STRUCTURED_AGENT, claude), adapter: claude },
    { definition: implementedBy(CODEX_STRUCTURED_AGENT, codex), adapter: codex },
    { definition: implementedBy(OPENCODE_STRUCTURED_AGENT, codex), adapter: codex }
  ])
}

/** Keep real declarations for tests that add adapter methods per case. */
export function claudeAndOpenCodeDeclared(): StructuredAgentRegistry {
  const unused = (): never => {
    throw new Error('a registry never calls its adapters')
  }
  return claudeAndOpenCodeAgents({
    ...NO_METHODS,
    compact: unused,
    changeThreadGoal: unused,
    prepareRewind: async (input) => ({
      ok: true,
      revert: { threadId: 'thread', beforeTurnId: input.beforeTurnId, keptTurnId: null }
    }),
    rewind: unused,
    recoverRewind: unused,
    copyConversation: unused
  })
}

export function claudeAndOpenCodeRouter(
  adapters: { claude: StructuredAgentSessionAdapter; codex: StructuredAgentSessionAdapter },
  closeAdapters: () => Promise<void>
): StructuredAgentSessionAdapterRouter {
  return new StructuredAgentSessionAdapterRouter(claudeAndOpenCodeAgents(adapters), closeAdapters)
}

function implementedBy(
  definition: StructuredAgentDefinition,
  adapter: StructuredAgentSessionAdapter
): StructuredAgentDefinition {
  const declared = definition.capabilities
  return {
    ...definition,
    capabilities: {
      ...declared,
      fork: adapter.copyConversation ? declared.fork : undefined,
      compact: declared.compact && Boolean(adapter.compact),
      threadGoal: declared.threadGoal && Boolean(adapter.changeThreadGoal),
      rewind:
        declared.rewind &&
        Boolean(adapter.forkForRewind || (adapter.rewind && adapter.recoverRewind))
    }
  }
}
