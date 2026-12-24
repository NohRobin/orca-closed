import { StringDecoder } from 'node:string_decoder'
import { isMissingProviderExecutable } from '../../provider-process/provider-executable-missing'
import { mergeCommandEnvironment } from '../../../shared/shell/launch/command-environment'
import { withAgentOutboundGuardEnv } from '../../../shared/agent-launch/environment/agent-outbound-guard-env'
import { guardClaudeGeneration } from '../execution/claude-generation-guard'
import type { CommandTemplateBackslash } from '../../../shared/source-control/ai/generation/commit-message-prompt'
import {
  getAgentModelProbeSpec,
  type AgentModelProbeSpec
} from '../../../shared/agent-session/options/model-catalog/agent-model-probe-spec'
import type { CommitMessagePlan } from '../../../shared/source-control/ai/generation/commit-message-plan'
import {
  runClaudeBackgroundAttempts,
  type ClaudeBackgroundFailedExit
} from '../../../shared/text-generation/launch/claude-background-run-isolation'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import {
  finalizeModelDiscoveryOutput,
  planModelDiscovery,
  staticModelDiscoveryResult
} from './commit-message-model-discovery-policy'
import {
  MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES,
  SOURCE_CONTROL_GENERATION_TIMEOUT_MS
} from '../execution/source-control-generation-limits'
import { managedGenerationBinary } from '../execution/managed-generation-binary'
import { agentHostFailure } from '../failures/source-control-agent-failure'
import { claudeLoginRenewalDue } from '../../claude-accounts/runtime-auth/claude-login-renewal-due'
import { killSourceControlAgentProcess } from '../execution/source-control-agent-termination'
import type {
  DiscoverCommitMessageModelsResult,
  LocalProcessExecution,
  SpawnedSourceControlAgentProcess,
  SpawnSourceControlAgent
} from '../source-control-text-generation-types'

export type CommitMessageModelDiscoveryLocalOptions = {
  cwd?: string
  wslDistro?: string
}

type DiscoverModelsLocalInput = {
  agentId: TuiAgent
  env: NodeJS.ProcessEnv | undefined
  agentCommandOverride?: string
  options: CommitMessageModelDiscoveryLocalOptions
  backslash: CommandTemplateBackslash
  spawnAgent: SpawnSourceControlAgent
  /** Actual spawned command when it differs from the plan; missing binaries return a typed failure. */
  binary?: string
}

export async function discoverModelsLocal(
  input: DiscoverModelsLocalInput
): Promise<DiscoverCommitMessageModelsResult> {
  const spec = getAgentModelProbeSpec(input.agentId)
  if (!spec) {
    return { success: false, error: `Agent "${input.agentId}" does not support model discovery.` }
  }
  if (spec.modelSource === 'static' || !spec.modelDiscovery) {
    return staticModelDiscoveryResult(spec)
  }

  const planned = planModelDiscovery(spec, input.agentCommandOverride, input.backslash)
  if (!planned.ok) {
    return { success: false, error: planned.error }
  }
  // Chats and text tasks run Orca's copy of an agent the user hasn't installed (#53831); listing its models must too.
  const managed = input.agentCommandOverride?.trim()
    ? null
    : await managedGenerationBinary(
        input.agentId,
        planned.plan,
        {
          kind: 'local',
          cwd: input.options.cwd ?? '',
          env: input.env,
          wslDistro: input.options.wslDistro
        },
        // Discovery spawns with useCwdForNative: false and its host cache shares native results
        // across workspaces; resolution must not depend on the workspace either.
        false
      )
  const probe = managed === null ? input : { ...input, binary: managed }
  const mergedEnv = mergeCommandEnvironment(
    input.env,
    planned.plan.env,
    input.options.wslDistro ? 'linux' : process.platform
  )
  const env = input.options.wslDistro
    ? mergedEnv
    : withAgentOutboundGuardEnv(mergedEnv ?? process.env, input.agentId, {
        platform: process.platform
      })
  // A listing that renews the login can exit before saving it; pickers keep their saved list.
  if (
    input.agentId === 'claude' &&
    !input.options.wslDistro &&
    (await claudeLoginRenewalDue(env ?? process.env))
  ) {
    return { success: false, error: 'Claude models are listed again after its sign-in renews.' }
  }
  const attempt = await runClaudeBackgroundAttempts({
    agentId: input.agentId,
    run: async (strictMcp): ReturnType<typeof discoverModelsOnce> => {
      const rebuilt = strictMcp
        ? planned
        : planModelDiscovery(spec, input.agentCommandOverride, input.backslash, strictMcp)
      if (!rebuilt.ok) {
        return { result: { success: false, error: rebuilt.error } }
      }
      const plan = await guardClaudeGeneration(rebuilt.plan, {
        agentId: input.agentId,
        cwd: input.options.cwd ?? process.cwd(),
        env,
        wslDistro: input.options.wslDistro
      })
      return plan
        ? discoverModelsOnce(probe, spec, plan, env)
        : {
            result: {
              success: false,
              error: 'Claude model discovery skipped without an internal ANTHROPIC_BASE_URL.'
            }
          }
    },
    failedExit: (outcome) => (outcome.result.success ? undefined : outcome.failedExit)
  })
  return attempt.result
}

async function discoverModelsOnce(
  input: DiscoverModelsLocalInput,
  spec: AgentModelProbeSpec,
  plan: CommitMessagePlan,
  env: NodeJS.ProcessEnv | undefined
): Promise<{ result: DiscoverCommitMessageModelsResult; failedExit?: ClaudeBackgroundFailedExit }> {
  let failedExit: ClaudeBackgroundFailedExit | undefined

  const binary = input.binary ?? plan.binary
  const couldNotStart = `${spec.label} model discovery could not be started. Check the agent CLI configuration and try again.`
  const startFailure = (error: unknown): DiscoverCommitMessageModelsResult => ({
    success: false,
    ...(isMissingProviderExecutable(error, binary)
      ? { unavailable: { reason: 'cliMissing' as const } }
      : {}),
    error: couldNotStart
  })
  const startDiscovery = (): LocalProcessExecution<DiscoverCommitMessageModelsResult> => {
    let markProcessClosed!: () => void
    const processClosed = new Promise<void>((resolve) => {
      markProcessClosed = resolve
    })
    const result = new Promise<DiscoverCommitMessageModelsResult>((resolve) => {
      let child: SpawnedSourceControlAgentProcess
      try {
        child = input.spawnAgent({
          binary,
          args: plan.args,
          cwd: input.options.cwd,
          env: input.options.wslDistro ? input.env : { ...env, ...plan.env },
          commandEnv: plan.env,
          wslDistro: input.options.wslDistro,
          stdinMode: plan.stdinPayload === null ? 'ignore' : 'pipe',
          useCwdForNative: false
        })
        if (plan.stdinPayload !== null) {
          child.stdin?.on?.('error', () => {})
          child.stdin?.end(plan.stdinPayload)
        }
      } catch (error) {
        markProcessClosed()
        console.error('[commit-message] Failed to spawn model discovery:', error)
        resolve(startFailure(error))
        return
      }

      let stdout = ''
      // Count bytes read from both streams; the budget bounds raw input, not retained text.
      let outputBytes = 0
      let stderr = ''
      let outputLimitExceeded = false
      let settled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      let terminationComplete: Promise<void> | null = null
      let detachChildListeners = (): void => {}
      const startTermination = (): void => {
        terminationComplete ??= killSourceControlAgentProcess(child)
      }
      const markClosedAfterTermination = (): void => {
        void (terminationComplete ?? Promise.resolve()).then(markProcessClosed)
      }
      const finish = (value: DiscoverCommitMessageModelsResult): void => {
        if (settled) {
          return
        }
        settled = true
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        detachChildListeners()
        markProcessClosed()
        resolve(value)
      }
      timer = setTimeout(() => {
        startTermination()
        finish({
          success: false,
          error: `${spec.label} model discovery timed out after ${SOURCE_CONTROL_GENERATION_TIMEOUT_MS / 1000}s.`
        })
      }, SOURCE_CONTROL_GENERATION_TIMEOUT_MS)

      const stdoutDecoder = new StringDecoder('utf8')
      const stderrDecoder = new StringDecoder('utf8')
      const onData = (chunk: Buffer, append: (bytes: Buffer) => void): void => {
        outputBytes += chunk.byteLength
        if (outputBytes > MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES) {
          outputLimitExceeded = true
          startTermination()
          finish({ success: false, error: `${spec.label} returned too much model data.` })
          return
        }
        append(chunk)
      }
      const onStdoutData = (chunk: Buffer): void =>
        onData(chunk, (bytes) => (stdout += stdoutDecoder.write(bytes)))
      const onStderrData = (chunk: Buffer): void =>
        onData(chunk, (bytes) => (stderr += stderrDecoder.write(bytes)))
      const onError = (error: Error): void => {
        if (!child.pid) {
          markProcessClosed()
        }
        finish({
          success: false,
          ...(isMissingProviderExecutable(error, binary)
            ? { unavailable: { reason: 'cliMissing' as const } }
            : {}),
          error:
            (error as NodeJS.ErrnoException).code === 'ENOENT'
              ? `${spec.modelDiscovery?.binary ?? spec.binary} not found on PATH. Install ${spec.label} to discover models.`
              : `${spec.label} model discovery failed to start. Check the agent CLI configuration and try again.`
        })
      }
      const onClose = (code: number | null): void => {
        markClosedAfterTermination()
        if (child.outcomeLost) {
          finish({ success: false, ...agentHostFailure(spec.label) })
          return
        }
        stdout += stdoutDecoder.end()
        stderr += stderrDecoder.end()
        if (!settled && !outputLimitExceeded) {
          failedExit = { exitCode: code, stdout, stderr }
        }
        finish(
          outputLimitExceeded
            ? { success: false, error: `${spec.label} returned too much model data.` }
            : finalizeModelDiscoveryOutput(spec, stdout, stderr, code)
        )
      }
      child.stdout?.on('data', onStdoutData)
      child.stderr?.on('data', onStderrData)
      child.on('error', onError)
      child.on('close', onClose)
      detachChildListeners = () => {
        child.stdout?.off?.('data', onStdoutData)
        child.stderr?.off?.('data', onStderrData)
        child.off?.('error', onError)
        child.off?.('close', onClose)
      }
    })
    return { result, processClosed }
  }
  const result = await startDiscovery().result
  return { result, failedExit }
}
