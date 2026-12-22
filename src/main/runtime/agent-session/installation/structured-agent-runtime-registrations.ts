import { registerAcpRelayAgent } from '../../../acp/process/acp-relay-work-markers'
import { AcpAtRestCommandCatalog } from '../../../acp/discovery/acp-at-rest-commands'
import { resolveNativeChatVisualsSkillLocation } from '../../../native-chat/conversation-files/native-chat-visuals-skill-location'
import { claudeStructuredLaunchPart } from '../../../claude/structured/launch/claude-structured-launch-resolution'
import { withClaudeWorkspaceTrust } from '../../../claude/structured/launch/claude-structured-workspace-trust'
import { claudeNamingInvocation } from '../../../claude/conversation-naming/claude-naming-invocation'
import { createClaudeCommandCatalogProbe } from '../../../claude/command-catalog/claude-command-catalog-probe'
import { CLAUDE_STRUCTURED_AGENT } from '../../../claude/structured/claude-structured-agent-definition'
import { agentSessionAttachmentStoreRoot } from '../../../native-chat/agent-session-attachments/agent-session-attachment-references'
import { journalSqlReads } from '../../../native-chat/agent-session-journal/journal-sql-reads'
import { createStructuredClaudeRuntimeAdapter } from './structured-claude-runtime-adapter'
import {
  acpConversationTitleSyncDeps,
  nameChatFromClaudeRename
} from '../naming/claude-user-rename'
import { claudeAtRestDiscovery } from './structured-agent-at-rest-discovery'
import { acpListsCommandsAtRest } from '../../../acp/discovery/acp-model-discovery-policy'
import type { AcpLaunchSpec } from '../../../acp/launch/acp-launch-contract'
import { acpStructuredAgentDefinition } from '../../../acp/session/acp-structured-agent-definitions'
import type { SavedProviderTurnReads } from '../../../native-chat/agent-session-journal/journal-provider-turn-saved'
import { createAcpAgentConnection } from '../../../acp/process/acp-agent-connection'
import { createOpenCodeAcpConnection } from '../../../opencode/acp/opencode-acp-connection'
import { acpStructuredLaunchPart } from '../../../acp/launch/acp-structured-launch-resolution'
import { AcpStructuredSessionAdapter } from '../../../acp/session/acp-structured-session-adapter'
import {
  claudeLaunchEnvOverlay,
  claudeListingDeps
} from '../model-catalog/structured-agent-model-catalog-discovery'
import {
  composeStructuredLaunch,
  composeStructuredLaunchRead,
  structuredAgentLaunchSources
} from '../launch/structured-agent-launch-composition'
import {
  STRUCTURED_AGENT_RUNTIME_CATALOG,
  type StructuredAgentRuntimeCatalogEntry
} from './structured-agent-runtime-metadata'
import type {
  StructuredAgentAdapterContext,
  StructuredAgentRuntimeAdapter,
  StructuredAgentRuntimeRegistration
} from './structured-agent-runtime-registration-types'

function savedProviderTurns(context: StructuredAgentAdapterContext): SavedProviderTurnReads {
  const { readers } = context.journalDatabase
  return {
    hasProviderTurn: (sessionId, nativeId, sinceFence) =>
      journalSqlReads(readers, sessionId).hasProviderTurn(nativeId, sinceFence),
    hasRecordedItem: (sessionId, itemId) =>
      journalSqlReads(readers, sessionId).hasRecordedItem(itemId)
  }
}

function createClaudeAdapter(
  context: StructuredAgentAdapterContext
): StructuredAgentRuntimeAdapter {
  const { deps, store, followUps, host } = context
  const overlay = claudeLaunchEnvOverlay(deps).resolveEnv
  const resolveAccountHome = deps.resolveAgentAccountHome
  return createStructuredClaudeRuntimeAdapter({
    store,
    ...(deps.bindClaudeRateLimits ? { bindAccountRateLimits: deps.bindClaudeRateLimits } : {}),
    namingInputs: claudeNamingInvocation(
      structuredAgentLaunchSources(context),
      () => deps.resolveLaunchArgs('claude'),
      deps.resolveClaudeCommand
    ),
    resolveWorkspacePath: deps.resolveWorkspacePath,
    ...(resolveAccountHome ? { resolveAccountHome: () => resolveAccountHome('claude') } : {}),
    resolveLaunch: composeStructuredLaunch(
      CLAUDE_STRUCTURED_AGENT,
      structuredAgentLaunchSources(context),
      withClaudeWorkspaceTrust(
        claudeStructuredLaunchPart({
          resolveLaunchArgs: () => deps.resolveLaunchArgs('claude'),
          ...(deps.resolveClaudeCommand ? { resolveCommand: deps.resolveClaudeCommand } : {}),
          resolveAuthPolicy: deps.resolveClaudeAuthPolicy,
          ...(deps.nativeChatClaudeArtifactTool
            ? { artifactTool: deps.nativeChatClaudeArtifactTool }
            : {}),
          attachmentDirectory: agentSessionAttachmentStoreRoot(deps.stateDirectory),
          ...(deps.claudeCliFlags ? { cliFlags: deps.claudeCliFlags } : {}),
          ...(deps.nativeChatPromptSuggestions
            ? { promptSuggestions: deps.nativeChatPromptSuggestions }
            : {})
        }),
        deps.workspaceTrust
      )
    ),
    ...(deps.resolveClaudeCommand ? { resolveClaudeCommand: deps.resolveClaudeCommand } : {}),
    ...(deps.claudeCliFlags ? { claudeCliFlags: deps.claudeCliFlags } : {}),
    ...(overlay ? { resolveClaudeLaunchEnv: overlay } : {}),
    resolveClaudeInheritedEnv: context.environment.resolveBaseEnvironment,
    atRestCommandProbe: createClaudeCommandCatalogProbe(claudeListingDeps(context)),
    atRestDiscovery: claudeAtRestDiscovery(deps),
    onLifecycleEvent: context.deliverLifecycle,
    logger: deps.logger,
    onChildWorkEvidence: (sessionId, evidence, producer) =>
      host()?.publishChildWorkEvidence(sessionId, evidence, producer),
    onDispatchSettledLate: followUps.onDispatchSettledLate,
    onUserRenamed: nameChatFromClaudeRename({
      naming: deps.conversationNaming,
      logger: deps.logger
    }),
    ...(deps.openClaudeConnection ? { openClaudeConnection: deps.openClaudeConnection } : {}),
    ...(deps.readProcessStartTime ? { readProcessStartTime: deps.readProcessStartTime } : {})
  })
}

function createAcpAdapter(
  spec: AcpLaunchSpec
): StructuredAgentRuntimeRegistration['createAdapter'] {
  registerAcpRelayAgent(spec)
  return (context) => {
    const { deps, followUps } = context
    const savedSession = savedProviderTurns(context)
    const definition = acpStructuredAgentDefinition(spec)
    const sources = structuredAgentLaunchSources(context)
    const rawPart = acpStructuredLaunchPart(spec, {
      savedSession,
      ...deps.acpLaunchCommand,
      resolveLaunchArgs: () => deps.resolveLaunchArgs(spec.agent),
      dataDirectory: deps.stateDirectory,
      logger: deps.logger
    })
    const part = rawPart
    return new AcpStructuredSessionAdapter({
      spec,
      textTaskLaunch: {
        resolveEnvironment: sources.resolveBaseEnvironment,
        resolveLaunchEnv: sources.resolveAgentLaunchEnv,
        resolveCommandSettings: sources.resolveCommandSettings,
        refreshEnvironmentAfterMiss: sources.refreshAfterMissingProgram,
        ...deps.acpLaunchCommand,
        dataDirectory: deps.stateDirectory
      },
      // A throwaway session in the chat's folder reports the commands that chat gets.
      ...(acpListsCommandsAtRest(spec.modelDiscovery)
        ? {
            atRestCommands: new AcpAtRestCommandCatalog(spec, {
              ...deps.acpLaunchCommand,
              resolveWorkspacePath: deps.resolveWorkspacePath,
              resolveEnvironment: context.environment.resolveBaseEnvironment,
              refreshEnvironmentAfterMiss: context.environment.refreshAfterMissingProgram,
              resolveLaunchEnv: deps.resolveAgentLaunchEnv,
              resolveCommandSettings: deps.resolveAgentCommandSettings,
              dataDirectory: deps.stateDirectory,
              resolveVisualsSkill: () =>
                deps.nativeChatVisuals && deps.nativeChatVisuals.isEnabled?.() !== false
                  ? resolveNativeChatVisualsSkillLocation()
                  : Promise.resolve(null),
              logger: deps.logger
            })
          }
        : {}),
      resolveLaunch: composeStructuredLaunch(definition, sources, part),
      readLaunch: composeStructuredLaunchRead(definition, sources, part),
      dataDirectory: deps.stateDirectory,
      resolveLaunchArgs: () => deps.resolveLaunchArgs(spec.agent),
      connect:
        deps.openAcpConnection ??
        (spec.agent === 'opencode' || spec.agent === 'opencode2'
          ? createOpenCodeAcpConnection
          : createAcpAgentConnection),
      onChildWorkEvidence: (sessionId, evidence, producer) =>
        context.host()?.publishChildWorkEvidence(sessionId, evidence, producer),
      keptWork: async (sessionId) => {
        const work = await context.host()?.currentWork(sessionId)
        // The oldest unanswered send is the prompt the agent owes; later ones are queued behind it.
        const sends = work?.restatedSubmissions() ?? []
        const send = sends[0]
        const turn = work?.activeTurn()
        const body = turn?.item.body
        const sentAt =
          body?.kind === 'turn' ? (body.requestedAt ?? body.startedAt) : send?.submittedAt
        return {
          turnId: turn?.turnId ?? null,
          unansweredSendId: send?.clientMessageId ?? null,
          unansweredSendIds: sends.map((s) => s.clientMessageId),
          sentAt: sentAt ?? null
        }
      },
      ...(deps.readProcessStartTime ? { readProcessStartTime: deps.readProcessStartTime } : {}),
      onDispatchSettledLate: followUps.onDispatchSettledLate,
      persistResumePoint: async ({ sessionId, fence, handle }) => {
        await context.store.updateRecord(sessionId, {
          kind: 'resume-point',
          args: { fence, handle, now: Date.now() }
        })
      },
      logger: deps.logger,
      ...acpConversationTitleSyncDeps({
        source: spec.agent,
        store: context.store,
        naming: deps.conversationNaming,
        logger: deps.logger
      }),
      onEvent: context.deliverLifecycle
    })
  }
}

function registrationWithAdapter(
  entry: StructuredAgentRuntimeCatalogEntry
): StructuredAgentRuntimeRegistration {
  // Keep overrides visible through both the metadata and full-registration views.
  switch (entry.kind) {
    case 'claude':
      return Object.assign(entry.metadata, { createAdapter: createClaudeAdapter })
    case 'acp':
      return Object.assign(entry.metadata, { createAdapter: createAcpAdapter(entry.spec) })
  }
}

export const STRUCTURED_AGENT_RUNTIME_REGISTRATIONS: readonly StructuredAgentRuntimeRegistration[] =
  STRUCTURED_AGENT_RUNTIME_CATALOG.map(registrationWithAdapter)

/** The registration of `agent`; null for an agent this runtime does not drive. */
export function structuredAgentRuntimeRegistration(
  agent: string
): StructuredAgentRuntimeRegistration | null {
  return (
    STRUCTURED_AGENT_RUNTIME_REGISTRATIONS.find(({ definition }) => definition.agent === agent) ??
    null
  )
}
