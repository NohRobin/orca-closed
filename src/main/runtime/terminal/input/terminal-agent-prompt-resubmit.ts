import { OrcaRuntimeWithTitlelessPaneAgentIdentity } from '../wait/titleless-pane-agent-identity'
import type { RuntimeAgentPromptWriteOptions } from './agent-prompt-write-options'
import {
  AGENT_PROMPT_SUBMIT,
  isHeldAgentPromptDraft,
  openCodeCollapsesPaste
} from '../../../../shared/agent-launch/startup/agent-prompt-injection'
import type { AgentPromptActivity } from './agent-prompt-submission-verification'
import {
  isAgentPromptStalledError,
  verifyAgentPromptSubmission
} from './agent-prompt-submission-verification'
import { TUI_AGENT_CONFIG } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import type { TerminalAgent } from '../../../../shared/agent-status/identity/terminal-agent'
import {
  readAgentComposerDraftFromScreen,
  readRecognizedAgentComposerDraftFromContext,
  verifyDeferredPointerOnProviderScreen,
  type DeferredPointerComposerState
} from './agent-composer-draft-reader'

/** How often a held prompt is re-read when the agent sets no blind-retry delay. */
const HELD_PROMPT_RECHECK_MS = 1000
type HeldAgentPrompt = {
  baseline: AgentPromptActivity
  readActivity: () => AgentPromptActivity
  /** Synchronous writability recheck run after the last await, immediately before retry Enter. */
  assertWritable?: () => void
  prompt: string | undefined
  heldBudgetMs: number
}

/** Whether an OpenCode send keeps retrying past its resolution: OpenCode inserts a paste it
 *  collapses into `[Pasted ~N lines]` asynchronously, so an Enter that beats it leaves the prompt
 *  unsent (#45760). */
function armsOpenCodePasteRetry(held: HeldAgentPrompt): boolean {
  return held.prompt !== undefined && openCodeCollapsesPaste(held.prompt)
}

export abstract class OrcaRuntimeWithResubmitHeldAgentPrompt extends OrcaRuntimeWithTitlelessPaneAgentIdentity {
  /** The extra Enters a send waits for; OpenCode's retries run on after the send instead. */
  protected resubmitHeldAgentPromptForSend(
    ptyId: string,
    generation: number,
    options: RuntimeAgentPromptWriteOptions,
    held: HeldAgentPrompt
  ): Promise<number> {
    const agent = this.getPtyAgent(ptyId)
    const retriesAfterSend = agent === 'opencode' || agent === 'opencode2'
    // Why: a busy OpenCode steers or queues the send, with no new turn edge to end the wait on.
    if (retriesAfterSend && held.baseline.status === 'working') {
      return Promise.resolve(0)
    }
    if (!retriesAfterSend) {
      return this.resubmitHeldAgentPrompt(ptyId, generation, agent, options, held)
    }
    if (armsOpenCodePasteRetry(held)) {
      // Why: its first recheck is a second away, so it must not delay the send's acceptance.
      const retry = this.resubmitHeldAgentPrompt(ptyId, generation, agent, options, held).then(
        () => undefined,
        () => undefined
      )
      options.onHeldPromptRetry?.(retry)
    }
    return Promise.resolve(0)
  }

  /** Arms, before a typed mailbox notice's Enter, the same held-prompt retry a send gets: at most one
   *  more Enter while the composer shows exactly the notice. Resolves true when it still waits there
   *  or the screen can't be read; null when the agent is busy, whose queued notice starts no turn to confirm it by. */
  protected armMailNoticeSubmitCheck(
    handle: string,
    ptyId: string,
    notice: string,
    isCurrent: () => boolean
  ): (() => Promise<boolean>) | null {
    let baseline: AgentPromptActivity
    try {
      baseline = this.getAgentPromptActivity(handle, ptyId)
    } catch {
      return null
    }
    if (baseline.status === 'working' || baseline.status === 'permission') {
      return null
    }
    const agent = this.getPtyAgent(ptyId)
    const assertMailNoticeWritable = (): void => {
      if (!isCurrent()) {
        throw new Error('terminal_handle_stale')
      }
      if (this.isPtyStopRequested(ptyId)) {
        throw new Error('terminal_not_writable')
      }
      if (this.isPtyBlockedForMailDelivery(ptyId)) {
        throw new Error('agent_prompt_blocked')
      }
    }
    const held: HeldAgentPrompt = {
      baseline,
      readActivity: () => this.getAgentPromptActivity(handle, ptyId),
      assertWritable: assertMailNoticeWritable,
      prompt: notice,
      // Why one retry interval: the notice's Enter already waited out its paste.
      heldBudgetMs:
        (agent ? TUI_AGENT_CONFIG[agent]?.submitRetryDelayMs : undefined) ?? HELD_PROMPT_RECHECK_MS
    }
    const options: RuntimeAgentPromptWriteOptions = {
      inputKind: 'orchestration',
      signal: this.getPtyLifecycleSignal(ptyId),
      beforeWrite: assertMailNoticeWritable
    }
    return async () => {
      const resubmits = await this.resubmitHeldAgentPrompt(
        ptyId,
        baseline.generation,
        agent,
        options,
        held
      )
      try {
        if (!isCurrent() || (await agentPromptSettledWithin(held, 0, options.signal))) {
          return false
        }
        const draft = await this.readHeldPromptDraft(ptyId, agent)
        // An unreadable screen can't show the notice was taken: report it as one that may wait.
        return (
          isCurrent() && (draft === null || isHeldAgentPromptDraft(draft, notice, 1 + resubmits))
        )
      } catch {
        return isCurrent()
      }
    }
  }

  /** Retry blind Enter and drafts held by Windows input-record pastes or OpenCode's async paste; retries cannot fail a submitted prompt. */
  private async resubmitHeldAgentPrompt(
    ptyId: string,
    generation: number,
    agent: TerminalAgent | null,
    options: RuntimeAgentPromptWriteOptions,
    held: HeldAgentPrompt
  ): Promise<number> {
    const retryDelayMs = agent ? TUI_AGENT_CONFIG[agent]?.submitRetryDelayMs : undefined
    const prompt = held.prompt
    const openCode = agent === 'opencode' || agent === 'opencode2'
    const gated = held.heldBudgetMs > 0 && prompt !== undefined
    let blind = options.composerReady === true && retryDelayMs !== undefined
    if (!blind && !gated) {
      return 0
    }
    const recheckMs = retryDelayMs ?? HELD_PROMPT_RECHECK_MS
    const retryStartedAt = Date.now()
    // Why one recheck past the budget: the burst can end just before it, and a held prompt still needs Enter then.
    const deadline = retryStartedAt + held.heldBudgetMs + recheckMs
    let resubmits = 0
    let gatedResubmits = 0
    let consecutiveGoneReads = 0
    try {
      do {
        const waitMs = blind ? recheckMs : Math.min(recheckMs, deadline - Date.now())
        if (await agentPromptSettledWithin(held, Math.max(0, waitMs), options.signal)) {
          return resubmits
        }
        this.assertAgentPromptGeneration(ptyId, generation)
        // Retry only our prompt: Enter could submit user text or answer an overlay.
        const holdsPrompt = async (): Promise<boolean> =>
          prompt !== undefined &&
          isHeldAgentPromptDraft(
            (await this.readHeldPromptDraft(ptyId, agent)) ?? undefined,
            prompt,
            1 + resubmits
          )
        if (!blind && !(await holdsPrompt())) {
          // Gone after a gated retry means it was taken; before one, the burst may still be read.
          // OpenCode paints its draft once a file stat resolves; gated retries require two consecutive
          // gone reads so a single mid-repaint frame does not abort the retry budget.
          if (openCode || (gatedResubmits > 0 && ++consecutiveGoneReads >= 2)) {
            return resubmits
          }
          continue
        }
        consecutiveGoneReads = 0
        await options.beforeWrite?.(ptyId)
        // Recheck after yielding: read the screen before the synchronous deadline/turn checks to avoid stale writes.
        if (!blind) {
          if (!(await holdsPrompt())) {
            if (openCode || ++consecutiveGoneReads >= 2) {
              return resubmits
            }
            continue
          }
          consecutiveGoneReads = 0
          if (Date.now() >= deadline) {
            return resubmits
          }
        }
        if (await agentPromptSettledWithin(held, 0, options.signal)) {
          return resubmits
        }
        held.assertWritable?.()
        if (!this.ptyController?.write(ptyId, AGENT_PROMPT_SUBMIT, options.inputKind)) {
          return resubmits
        }
        resubmits += 1
        if (blind) {
          blind = false
        } else {
          gatedResubmits += 1
        }
      } while (gated && Date.now() < deadline)
    } catch {
      // Why: a refused retry leaves the first Enter's verdict to the verification that follows.
    }
    return resubmits
  }

  /** Fail-closed synchronous check run after preparePtyScreenBeforeEnter on deferred mail Enters. */
  protected verifyDeferredMailPointerInComposer(
    ptyId: string,
    pointer: string
  ): DeferredPointerComposerState {
    const agent = this.getPaneTerminalAgent(ptyId) ?? this.getPtyAgent(ptyId)
    if (this.providerSnapshotPreferredPtys.has(ptyId)) {
      return verifyDeferredPointerOnProviderScreen(
        this.readCurrentProviderVisibleState(ptyId),
        pointer,
        agent
      )
    }
    const state = this.readWholeScreenModel(ptyId)
    if (
      !state ||
      state.unrepaintedReflowGrid !== undefined ||
      state.outputSequence < this.getPtyOutputSequence(ptyId) ||
      state.emulator.isSynchronizedOutput
    ) {
      return 'unreadable'
    }
    const context = state.emulator.getCursorLineContext()
    const draft = readRecognizedAgentComposerDraftFromContext(context, agent)
    if (draft === null) {
      // Unrecognised composers (focus-out frames) keep pre-fix Enter instead of releasing into a
      // blind redrive that would double-stage over the first pointer.
      return 'matched'
    }
    return isHeldAgentPromptDraft(draft || undefined, pointer, 0) ? 'matched' : 'missing'
  }

  /** The composer's text: undefined when empty, null when the screen could not be read. */
  private async readHeldPromptDraft(
    ptyId: string,
    agent: TerminalAgent | null
  ): Promise<string | null | undefined> {
    // Why: this read also catches the emulator up to the latest output.
    const screen = await this.readCurrentTerminalWaitScreen(ptyId)
    if (!screen) {
      return null
    }
    return readAgentComposerDraftFromScreen(
      screen,
      this.readWholeScreenModel(ptyId)?.emulator.getCursorLineContext() ?? null,
      agent
    )
  }
}

/** True once a turn started, or a permission prompt or new process makes another Enter unsafe. */
async function agentPromptSettledWithin(
  held: HeldAgentPrompt,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  pollMs?: number
): Promise<boolean> {
  try {
    await verifyAgentPromptSubmission({
      baseline: held.baseline,
      readActivity: held.readActivity,
      allowOutputEvidence: false,
      timeoutMs,
      pollMs,
      signal
    })
    return true
  } catch (error) {
    return !isAgentPromptStalledError(error)
  }
}
