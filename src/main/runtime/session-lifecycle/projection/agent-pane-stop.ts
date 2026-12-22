import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { RuntimePtyController } from '../../terminal/lifecycle/runtime-pty-controller-contract'

/** Stops a pane's agent for a restart in place, holding the pane's create claim until `release`. */
export async function stopAgentPane<Refusal extends string>(args: {
  ptyController: RuntimePtyController
  intentionalPtyStops: {
    mark: (
      ptyId: string,
      reason: 'replaced-resume' | 'replaced',
      inc: string | null
    ) => (s: boolean) => void
  }
  pty: { ptyId: string; worktreeId: string; incarnationId?: string | null }
  tabId: string
  leafId: string
  providerSession: AgentProviderSessionMetadata | null
  checkBeforeStop: () => Refusal | null
}) {
  const { ptyController, pty, tabId, leafId, providerSession, checkBeforeStop } = args
  let releasePaneCreate: (() => void) | undefined
  const release = () => releasePaneCreate?.()
  const refusal = checkBeforeStop()
  if (refusal) {
    return { ok: false as const, refusal, stopped: false, release }
  }
  try {
    releasePaneCreate = ptyController.claimStablePaneCreate?.({
      worktreeId: pty.worktreeId,
      connectionId: null,
      tabId,
      leafId
    })
    const settleStop = args.intentionalPtyStops.mark(
      pty.ptyId,
      providerSession ? 'replaced-resume' : 'replaced',
      pty.incarnationId ?? null
    )
    let stopped = false
    try {
      stopped = (await ptyController.stopAndWait?.(pty.ptyId)) === true
    } finally {
      settleStop(stopped)
    }
    return stopped
      ? { ok: true as const, stopped, release }
      : { ok: false as const, refusal: 'stop_failed' as const, stopped, release }
  } catch (error) {
    release()
    throw error
  }
}
