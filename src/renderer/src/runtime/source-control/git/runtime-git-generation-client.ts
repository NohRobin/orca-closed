import { generationTimeLimitParam } from '../../../../../shared/source-control/ai/generation/generation-time-limit'
import { getRepoIdFromWorktreeId } from '../../../../../shared/worktree/id'
import { textGenerationClientTimeoutMs } from '../../../../../shared/text-generation/text-generation-client-timeout'
import { localizeTextGenerationResult } from '@/lib/text-generation/text-generation-error-copy'
import {
  getRuntimeCommitMessageSettings,
  resolveLocalWorktreePath,
  type RuntimeGenerateCommitMessageOverrides,
  type RuntimeGenerateCommitMessageResult,
  type RuntimeGeneratePullRequestFieldsOverrides,
  type RuntimeGeneratePullRequestFieldsResult,
  type RuntimeGitContext,
  type RuntimePullRequestGenerationInput
} from './runtime-git-client-context'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

export async function generateRuntimeCommitMessage(
  context: RuntimeGitContext,
  overrides?: RuntimeGenerateCommitMessageOverrides
): Promise<RuntimeGenerateCommitMessageResult> {
  const target = context.target
  // The dialog rebuilds its params without the limit, so it is read here for every request.
  const timeLimit = generationTimeLimitParam(context.prefs?.sourceControlAi)
  if (target.kind === 'local' || !context.worktreeId) {
    const result = await window.api.git.generateCommitMessage({
      worktreePath: resolveLocalWorktreePath(context),
      // Why: the workspace suffix is part of the worktree metadata key.
      ...(context.worktreeId ? { worktreeId: context.worktreeId } : {}),
      repoId: context.worktreeId ? getRepoIdFromWorktreeId(context.worktreeId) : undefined,
      connectionId: context.connectionId,
      ...(overrides?.sourceControlAiResolvedParams
        ? {
            sourceControlAiResolvedParams: {
              ...overrides.sourceControlAiResolvedParams,
              ...timeLimit
            }
          }
        : {}),
      ...(overrides?.sourceControlAi ? { sourceControlAi: overrides.sourceControlAi } : {}),
      ...(overrides?.agentCmdOverrides ? { agentCmdOverrides: overrides.agentCmdOverrides } : {})
    })
    return localizeTextGenerationResult(result)
  }
  const rpcParams = {
    worktree: toRuntimeWorktreeSelector(context.worktreeId),
    ...getRuntimeCommitMessageSettings(context.target, context.prefs, context.connectionId),
    ...(overrides?.sourceControlAiResolvedParams
      ? {
          sourceControlAiResolvedParams: {
            ...overrides.sourceControlAiResolvedParams,
            ...timeLimit
          }
        }
      : {}),
    ...(overrides?.sourceControlAi ? { sourceControlAi: overrides.sourceControlAi } : {}),
    ...(overrides?.agentCmdOverrides ? { agentCmdOverrides: overrides.agentCmdOverrides } : {})
  }
  const result = await callRuntimeRpc<RuntimeGenerateCommitMessageResult>(
    target,
    'git.generateCommitMessage',
    rpcParams,
    { timeoutMs: textGenerationClientTimeoutMs(timeLimit.timeLimitSeconds) }
  )
  return localizeTextGenerationResult(result)
}

export async function cancelRuntimeGenerateCommitMessage(
  context: RuntimeGitContext
): Promise<void> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    await window.api.git.cancelGenerateCommitMessage({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId
    })
    return
  }
  await callRuntimeRpc(
    target,
    'git.cancelGenerateCommitMessage',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId) },
    { timeoutMs: 5_000 }
  )
}

export async function generateRuntimePullRequestFields(
  context: RuntimeGitContext,
  input: RuntimePullRequestGenerationInput,
  overrides?: RuntimeGeneratePullRequestFieldsOverrides
): Promise<RuntimeGeneratePullRequestFieldsResult> {
  const target = context.target
  // The dialog rebuilds its params without the limit, so it is read here for every request.
  const timeLimit = generationTimeLimitParam(context.prefs?.sourceControlAi)
  if (target.kind === 'local' || !context.worktreeId) {
    const result = await window.api.git.generatePullRequestFields({
      worktreePath: resolveLocalWorktreePath(context),
      // Why: the workspace suffix is part of the worktree metadata key.
      ...(context.worktreeId ? { worktreeId: context.worktreeId } : {}),
      repoId: context.worktreeId ? getRepoIdFromWorktreeId(context.worktreeId) : undefined,
      connectionId: context.connectionId,
      ...input,
      ...(overrides?.sourceControlAiResolvedParams
        ? {
            sourceControlAiResolvedParams: {
              ...overrides.sourceControlAiResolvedParams,
              ...timeLimit
            }
          }
        : {}),
      ...(overrides?.sourceControlAi ? { sourceControlAi: overrides.sourceControlAi } : {}),
      ...(overrides?.agentCmdOverrides ? { agentCmdOverrides: overrides.agentCmdOverrides } : {})
    })
    return localizeTextGenerationResult(result)
  }
  const rpcParams = {
    worktree: toRuntimeWorktreeSelector(context.worktreeId),
    ...input,
    ...getRuntimeCommitMessageSettings(context.target, context.prefs, context.connectionId),
    ...(overrides?.sourceControlAiResolvedParams
      ? {
          sourceControlAiResolvedParams: {
            ...overrides.sourceControlAiResolvedParams,
            ...timeLimit
          }
        }
      : {}),
    ...(overrides?.sourceControlAi ? { sourceControlAi: overrides.sourceControlAi } : {}),
    ...(overrides?.agentCmdOverrides ? { agentCmdOverrides: overrides.agentCmdOverrides } : {})
  }
  const result = await callRuntimeRpc<RuntimeGeneratePullRequestFieldsResult>(
    target,
    'git.generatePullRequestFields',
    rpcParams,
    { timeoutMs: textGenerationClientTimeoutMs(timeLimit.timeLimitSeconds) }
  )
  return localizeTextGenerationResult(result)
}

export async function cancelRuntimeGeneratePullRequestFields(
  context: RuntimeGitContext
): Promise<void> {
  const target = context.target
  if (target.kind === 'local' || !context.worktreeId) {
    await window.api.git.cancelGeneratePullRequestFields({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId
    })
    return
  }
  await callRuntimeRpc(
    target,
    'git.cancelGeneratePullRequestFields',
    { worktree: toRuntimeWorktreeSelector(context.worktreeId) },
    { timeoutMs: 5_000 }
  )
}
