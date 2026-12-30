import type WebSocket from 'ws'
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
export function refusesBrowserCdpLabCommand(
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

export type BrowserCdpLabSocketPolicy = {
  canConnect: () => boolean
  connected: () => void
  stopped: () => void
}
