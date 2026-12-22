import {
  agentPromptObservationSignal,
  assertAgentPromptRequestActive,
  createAgentPromptSignals
} from './agent-prompt-signals'
import { deliverPastedAgentPromptSubmit } from './agent-prompt-submit-delivery'
import { assertTerminalInputAdmitted } from './terminal-input-admission'
import type { RuntimeAgentPromptWriteOptions } from './agent-prompt-write-options'
import type {
  RuntimeTerminalPromptDelivery,
  RuntimeTerminalPromptSubmit,
  RuntimeTerminalPromptSubmitHold
} from '../../../../shared/terminal/runtime/runtime-terminal-send-contract'

import {
  getAgentPromptHeldSubmitBudgetMs,
  getTerminalPasteIngestMs
} from '../../../../shared/agent-launch/startup/agent-prompt-injection'

import {
  type AgentPromptActivity,
  type AgentPromptWaitTextCache,
  buildAcceptedAgentPromptDelivery,
  resolveAgentPromptEffectTimeoutMs,
  settleAcceptedAgentPromptDelivery,
  verifyAgentPromptSubmission
} from './agent-prompt-submission-verification'
import { OrcaRuntimeWithAgentPromptWriteGuards } from './terminal-agent-prompt-guards'
import type { OrcaRuntimeWithCreateAgentPromptRenderGate } from './terminal-agent-prompt-render'
import { isShellInFront } from './terminal-command-paint-record'

export abstract class OrcaRuntimeWithWriteTerminalAgentPrompt extends OrcaRuntimeWithAgentPromptWriteGuards {
  protected abstract createAgentPromptRenderGate(
    ...args: Parameters<OrcaRuntimeWithCreateAgentPromptRenderGate['createAgentPromptRenderGate']>
  ): ReturnType<OrcaRuntimeWithCreateAgentPromptRenderGate['createAgentPromptRenderGate']>

  protected async writeTerminalAgentPrompt(
    handle: string,
    ptyId: string,
    generation: number,
    pastePayload: string,
    options: RuntimeAgentPromptWriteOptions
  ): Promise<{ submits: number; bytesWritten: number; prompt?: RuntimeTerminalPromptDelivery }> {
    const observationSignal = agentPromptObservationSignal(options)
    assertAgentPromptRequestActive(observationSignal)
    this.assertAgentPromptGeneration(ptyId, generation)
    const lifecycleSignal = this.getPtyLifecycleSignal(ptyId)
    const { deliverySignal, admissionSignal } = createAgentPromptSignals(
      observationSignal,
      options.signal,
      lifecycleSignal
    )
    const incarnationId = this.ptysById.get(ptyId)?.incarnationId
    const permission = await this.createAgentPromptPermissionGuard(
      handle,
      ptyId,
      admissionSignal,
      options.onPermission
    )
    const permissionBaseline = permission.baseline
    const writeHostPlatform = this.getPtyWriteHostPlatform(ptyId)
    const waitTextCache: AgentPromptWaitTextCache = {}
    const { assertWritable, beforeWrite } = this.createAgentPromptWritabilityGuard(
      handle,
      ptyId,
      generation,
      incarnationId,
      options
    )
    let baseline!: AgentPromptActivity
    let pastedAt = 0
    let enteredAt = 0
    let renderWait: RuntimeTerminalPromptSubmit['renderWait']
    let withheldFor: RuntimeTerminalPromptSubmitHold | null = null
    const prompt = options.promptForSchedule
    const pasteByteLength = Buffer.byteLength(pastePayload, 'utf8')
    const pasteIngestMs = getTerminalPasteIngestMs(writeHostPlatform, pasteByteLength)
    let renderGate: ReturnType<
      OrcaRuntimeWithCreateAgentPromptRenderGate['createAgentPromptRenderGate']
    > = null
    const ensurePermissionSafe = (): Promise<void> | null => {
      assertWritable(admissionSignal)
      const catchUp = permission.checkSafe()
      if (!catchUp) {
        return null
      }
      return catchUp.then(() => {
        assertWritable(admissionSignal)
        permission.assertSafe()
      })
    }
    const createArmedRenderGate = () => {
      renderGate?.dispose()
      const next = options.composerReady
        ? null
        : this.createAgentPromptRenderGate(ptyId, pasteIngestMs, prompt)
      next?.arm()
      return next
    }
    try {
      await beforeWrite(admissionSignal)
      const prepSafe = ensurePermissionSafe()
      if (prepSafe) {
        await prepSafe
      }
      renderGate = createArmedRenderGate()
      assertTerminalInputAdmitted(this, ptyId, options.inputSource)
      if (!this.ptyController?.write(ptyId, pastePayload, options.inputKind)) {
        throw new Error('terminal_not_writable')
      }
      pastedAt = Date.now()
      const lastWrite = (): Promise<void> =>
        beforeWrite(deliverySignal).catch((error: unknown) => {
          throw options.suffixFailureError ? new Error(options.suffixFailureError) : error
        })
      ;({ baseline, pastedAt, enteredAt, renderWait, withheldFor } =
        await deliverPastedAgentPromptSubmit({
          initialPastedAt: pastedAt,
          renderGate,
          composerReady: options.composerReady,
          pasteIngestMs,
          pasteByteLength,
          prompt,
          writeHostPlatform,
          signal: deliverySignal,
          suffixFailureError: options.suffixFailureError,
          readAgent: () => this.getPtyAgent(ptyId),
          readLaunchWatch: () =>
            this.launchComposerReadyByPtyId.get(ptyId) ?? Promise.resolve(true),
          guardSubmit: (currentPastedAt) =>
            this.guardAgentPromptSubmit(handle, ptyId, options, {
              permissionBaseline,
              pastedAt: currentPastedAt,
              signal: deliverySignal,
              beforeWrite: lastWrite
            }),
          assertWritable: () => assertWritable(deliverySignal),
          readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
          catchUpPermissionIfLagging: (current) =>
            permission.catchUpIfLagging(current, deliverySignal, waitTextCache),
          assertSubmitSafe: (current) => permission.assertSubmitSafe(current),
          writeSubmit: (bytes) =>
            Boolean(this.ptyController?.write(ptyId, bytes, options.inputKind)),
          onSubmitWritten: options.onSubmitWritten
        }))
    } catch (error) {
      this.assertAgentPromptGeneration(ptyId, generation)
      throw error
    } finally {
      renderGate?.dispose()
    }
    const agent = this.getPtyAgent(ptyId)
    const submits = withheldFor
      ? 0
      : 1 +
        (await this.resubmitHeldAgentPromptForSend(
          ptyId,
          generation,
          {
            ...options,
            signal: admissionSignal,
            beforeWrite: () => beforeWrite(admissionSignal)
          },
          {
            baseline,
            readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
            assertWritable: () => assertWritable(admissionSignal),
            prompt,
            heldBudgetMs: getAgentPromptHeldSubmitBudgetMs(writeHostPlatform, agent, pastePayload)
          }
        ))
    const bytesWritten = pasteByteLength + submits
    const effectTimeoutMs = resolveAgentPromptEffectTimeoutMs(this.getPtyAgent(ptyId))
    if (!options.acceptQueued || !options.requestId) {
      await verifyAgentPromptSubmission({
        baseline,
        readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
        timeoutMs: effectTimeoutMs,
        signal: observationSignal
      })
      return { submits, bytesWritten }
    }
    const binding = this.getTerminalPromptRequestBinding(handle)
    const currentPty = this.ptysById.get(ptyId)
    const { settlementAgent, inputAccepted } = buildAcceptedAgentPromptDelivery({
      requestId: options.requestId,
      foregroundAgent: currentPty?.foregroundAgent,
      launchAgent:
        currentPty?.launchAgent ??
        (currentPty && !isShellInFront(currentPty) ? currentPty.launchCommandAgent : null),
      processIncarnation: binding.processIncarnation,
      generation,
      baseline,
      submit: withheldFor
        ? { pastedAt, renderWait, withheldFor }
        : { pastedAt, renderWait, enteredAt }
    })
    options.onInputAccepted?.({ handle, accepted: true, bytesWritten, prompt: inputAccepted })
    // Without a lifecycle verifier, report accepted input; inability to prove submission must not fail Dispatch.
    if (!settlementAgent || withheldFor) {
      return { submits, bytesWritten, prompt: inputAccepted }
    }
    this.registerAgentPromptRequest(
      ptyId,
      generation,
      options.requestId,
      baseline.workingSequence,
      baseline.explicitWorkingStartedAt
    )
    const promptDelivery = await settleAcceptedAgentPromptDelivery({
      inputAccepted,
      baseline,
      readActivity: () => this.getAgentPromptActivity(handle, ptyId, waitTextCache),
      acceptTurnStart: (evidence) =>
        this.acceptAgentPromptTurnStart(
          ptyId,
          generation,
          options.requestId!,
          baseline.workingSequence,
          baseline.explicitWorkingStartedAt,
          evidence
        ),
      forgetRequest: () => this.forgetAgentPromptRequest(ptyId, generation, options.requestId!),
      signal: observationSignal,
      timeoutMs: options.observationTimeoutMs ?? effectTimeoutMs
    })
    return { submits, bytesWritten, prompt: promptDelivery }
  }
}
