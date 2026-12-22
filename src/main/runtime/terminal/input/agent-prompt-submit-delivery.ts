import {
  AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS,
  AGENT_PROMPT_SUBMIT,
  getAgentPromptSubmitDelayMs,
  resolveAgentPromptSubmitDelayForAgent
} from '../../../../shared/agent-launch/startup/agent-prompt-injection'
import type { TerminalAgent } from '../../../../shared/agent-status/identity/terminal-agent'
import type {
  RuntimeTerminalPromptSubmit,
  RuntimeTerminalPromptSubmitHold
} from '../../../../shared/terminal/runtime/runtime-terminal-send-contract'
import type { RuntimeVisibleTerminalState } from '../records/runtime-terminal-state-records'
import { waitForAgentPromptDelay, waitForAgentPromptPromise } from './agent-prompt-signals'
import type { AgentPromptActivity } from './agent-prompt-submission-verification'

export type AgentPromptSubmitGuardResult = {
  held: RuntimeTerminalPromptSubmitHold | null
  checkNow: ((current: AgentPromptActivity) => RuntimeTerminalPromptSubmitHold | null) | null
  screen: RuntimeVisibleTerminalState | null
}

/** Runs post-paste settle, submit guards, and Enter write. */
export async function deliverPastedAgentPromptSubmit(args: {
  initialPastedAt: number
  renderGate: { wait(): Promise<RuntimeTerminalPromptSubmit['renderWait']> } | null
  composerReady?: boolean
  pasteIngestMs: number
  pasteByteLength: number
  prompt: string | undefined
  writeHostPlatform: NodeJS.Platform
  signal: AbortSignal
  suffixFailureError?: string
  readAgent: () => TerminalAgent | null
  readLaunchWatch: () => Promise<unknown>
  guardSubmit: (pastedAt: number) => Promise<AgentPromptSubmitGuardResult>
  assertWritable: () => void
  readActivity: () => AgentPromptActivity
  catchUpPermissionIfLagging: (baseline: AgentPromptActivity) => Promise<void> | null
  assertSubmitSafe: (baseline: AgentPromptActivity) => void
  writeSubmit: (bytes: string) => boolean
  onSubmitWritten?: () => void
}): Promise<{
  baseline: AgentPromptActivity
  pastedAt: number
  enteredAt: number
  renderWait: RuntimeTerminalPromptSubmit['renderWait']
  withheldFor: RuntimeTerminalPromptSubmitHold | null
}> {
  const { renderGate } = args
  const pastedAt = args.initialPastedAt
  let renderWait: RuntimeTerminalPromptSubmit['renderWait']

  if (renderGate) {
    renderWait = await waitForAgentPromptPromise(renderGate.wait(), args.signal)
  } else if (args.composerReady) {
    await waitForAgentPromptDelay(
      AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS + args.pasteIngestMs,
      args.signal
    )
  } else {
    await waitForAgentPromptPromise(args.readLaunchWatch(), args.signal)
    const submitDelayMs = args.prompt
      ? resolveAgentPromptSubmitDelayForAgent(args.writeHostPlatform, args.prompt, args.readAgent())
      : getAgentPromptSubmitDelayMs(args.writeHostPlatform, args.pasteByteLength)
    await waitForAgentPromptDelay(submitDelayMs, args.signal)
  }
  const submitGuard = await args.guardSubmit(pastedAt)
  let withheldFor = submitGuard.held
  args.assertWritable()
  let baseline = args.readActivity()
  // A withheld Enter leaves the pasted brief for the caller to report, not a failed send.
  if (withheldFor) {
    return { baseline, pastedAt, enteredAt: 0, renderWait, withheldFor }
  }
  const submitCatchUp = args.catchUpPermissionIfLagging(baseline)
  if (submitCatchUp) {
    await submitCatchUp
    args.assertWritable()
    baseline = args.readActivity()
  }
  withheldFor = submitGuard.checkNow?.(baseline) ?? null
  if (withheldFor) {
    return { baseline, pastedAt, enteredAt: 0, renderWait, withheldFor }
  }
  args.assertSubmitSafe(baseline)
  if (!args.writeSubmit(AGENT_PROMPT_SUBMIT)) {
    throw new Error(args.suffixFailureError ?? 'terminal_not_writable')
  }
  const enteredAt = Date.now()
  args.onSubmitWritten?.()
  return { baseline, pastedAt, enteredAt, renderWait, withheldFor: null }
}
