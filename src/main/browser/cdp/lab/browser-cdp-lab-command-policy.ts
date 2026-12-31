import type WebSocket from 'ws'
import type { BrowserCdpLabTargetGuard } from './browser-cdp-lab-target-guard'
import type { CdpDebuggerChannel } from '../debugger/cdp-debugger-channel'
import type { CdpClientResponseWriter } from '../transport/cdp-client-response-writer'

// Only what reading, clicking, typing and pressing need; everything else is refused.
const LAB_CDP_METHODS = new Set([
  'Accessibility.enable',
  'Accessibility.getFullAXTree',
  'Accessibility.getPartialAXTree',
  'Browser.getVersion',
  'DOM.describeNode',
  'DOM.enable',
  'DOM.focus',
  'DOM.getBoxModel',
  'DOM.getContentQuads',
  'DOM.getDocument',
  'DOM.getNodeForLocation',
  'DOM.querySelector',
  'DOM.querySelectorAll',
  'DOM.resolveNode',
  'DOM.scrollIntoViewIfNeeded',
  'Input.dispatchKeyEvent',
  'Input.dispatchMouseEvent',
  'Input.insertText',
  'Network.enable',
  'Page.enable',
  'Page.getFrameTree',
  'Page.getLayoutMetrics',
  'Runtime.callFunctionOn',
  'Runtime.enable',
  'Runtime.evaluate',
  'Runtime.releaseObject',
  'Runtime.releaseObjectGroup',
  'Runtime.runIfWaitingForDebugger',
  'Target.activateTarget',
  'Target.attachToBrowserTarget',
  'Target.attachToTarget',
  'Target.detachFromTarget',
  'Target.getTargetInfo',
  'Target.getTargets',
  'Target.setAutoAttach',
  'Target.setDiscoverTargets'
])

// agent-browser will not connect without these. Answered without running, so frames, workers and
// the page's requests stay out of reach.
const LAB_ANSWERED_METHODS = new Set(['Network.enable', 'Target.setAutoAttach'])

/** True once the lab answered the command itself, so it must not reach the page. */
function refusesBrowserCdpLabCommand(
  responder: CdpClientResponseWriter,
  client: WebSocket,
  id: number,
  command: { method: string; params?: Record<string, unknown> },
  frameSession: string | undefined
): boolean {
  const { method, params } = command
  if (
    frameSession !== undefined ||
    !LAB_CDP_METHODS.has(method) ||
    (params?.targetId !== undefined && params.targetId !== 'orca-proxy-target') ||
    params?.includeCommandLineAPI === true
  ) {
    responder.sendError(id, 'This CDP command is not available in the lab.', client)
    return true
  }
  if (LAB_ANSWERED_METHODS.has(method)) {
    responder.sendResult(id, {}, client)
    return true
  }
  return false
}

type Command = { id: number; method: string; params?: Record<string, unknown> }
const clientQueues = new WeakMap<object, Promise<void>>()

/** Runs the command if the lab has it, once the guard of the current action has let it through. */
export function runBrowserCdpLabCommand(
  {
    responder,
    client,
    page,
    guard
  }: {
    responder: CdpClientResponseWriter
    client: WebSocket
    page: Pick<CdpDebuggerChannel, 'sendDebuggerCommand'>
    guard: BrowserCdpLabTargetGuard | undefined
  },
  command: Command,
  frameSession: string | undefined,
  run: () => void
): void {
  const execute = (): Promise<void> | void => {
    if (!responder.isActiveClient(client)) {
      return
    }
    if (refusesBrowserCdpLabCommand(responder, client, command.id, command, frameSession)) {
      return
    }
    const refusal = guard?.check(command.method, command.params, (method, params) =>
      page.sendDebuggerCommand(method, params)
    )
    if (!refusal) {
      run()
      return
    }
    return refusal.then((reason) => {
      if (!responder.isActiveClient(client)) {
        return
      }
      if (reason) {
        responder.sendError(command.id, reason, client)
      } else {
        run()
      }
    })
  }

  const queued = clientQueues.get(client)
  if (!queued) {
    const pending = execute()
    if (!pending) {
      return
    }
    const settled = pending
      .catch(() => {})
      .finally(() => {
        if (clientQueues.get(client) === settled) {
          clientQueues.delete(client)
        }
      })
    clientQueues.set(client, settled)
    return
  }

  // Pipelined commands wait behind an async guard check so releases cannot overtake presses or bypass refusals.
  const next = queued
    .then(execute)
    .catch(() => {})
    .finally(() => {
      if (clientQueues.get(client) === next) {
        clientQueues.delete(client)
      }
    })
  clientQueues.set(client, next)
}

export type BrowserCdpLabSocketPolicy = {
  canConnect: () => boolean
  connected: () => void
  stopped: () => void
  guard?: BrowserCdpLabTargetGuard
}
