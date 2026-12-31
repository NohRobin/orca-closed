import type WebSocket from 'ws'
import { CdpLoopbackServer } from './cdp-loopback-server'
import type { WebContents } from 'electron'
import {
  runBrowserCdpLabCommand,
  type BrowserCdpLabSocketPolicy
} from '../lab/browser-cdp-lab-command-policy'
import { CdpClientResponseWriter } from './cdp-client-response-writer'
import { CdpSyntheticSessionRegistry } from './cdp-synthetic-session-registry'
import { CdpTargetDiscovery } from './cdp-target-discovery'
import { CdpDebuggerChannel } from '../debugger/cdp-debugger-channel'
import { CdpPageNavigationCommands } from '../commands/cdp-page-navigation-commands'
import { CdpDomFocusReplay } from '../input/cdp-dom-focus-replay'
import { CdpElementCapture } from '../commands/cdp-element-capture'
import { CdpPageCaptureCommands } from '../commands/cdp-page-capture-commands'
import type { CapturePaintHold } from '../debugger/guest-paint-hold'
import type { AgentInputFocusGuard } from '../input/agent-input-focus-guard'
import { CdpPageInputCommands, type ShowAgentPointer } from '../input/cdp-page-input-commands'
import { parseCdpClientCommand, type CdpClientCommandParse } from './cdp-client-command'
import { screenAgentCdpCommand } from './cdp-agent-storage-wipe-guard'
import {
  assertRemoteCliPageAccess,
  runUnderRemoteCliPageAdmission
} from '../../routing/input-ownership/remote-cli-page-admission'

export class CdpWsProxy {
  private readonly server: CdpLoopbackServer
  private client: WebSocket | null = null
  private detachClientListeners: (() => void) | null = null
  private stopped = false
  private readonly responder = new CdpClientResponseWriter(() => this.client)
  private readonly sessions = new CdpSyntheticSessionRegistry()
  private readonly discovery: CdpTargetDiscovery
  private readonly debuggerChannel: CdpDebuggerChannel
  private readonly navigation: CdpPageNavigationCommands
  private readonly domFocusReplay: CdpDomFocusReplay
  private readonly pageCapture: CdpPageCaptureCommands
  private readonly input: CdpPageInputCommands
  private pointAtNextResolvedNode = false
  private labClaimed = false
  readonly elementCapture = new CdpElementCapture()

  constructor(
    private readonly webContents: WebContents,
    holdPaint: CapturePaintHold,
    guardFocus: AgentInputFocusGuard = async () => () => {},
    showAgentPointer: ShowAgentPointer = async () => {},
    private readonly labPolicy?: BrowserCdpLabSocketPolicy
  ) {
    this.discovery = new CdpTargetDiscovery(webContents, this.responder, this.sessions, () =>
      this.getEndpoint()
    )
    this.server = new CdpLoopbackServer({
      discovery: (path, response) => this.discovery.handleHttpRequest(path, response),
      connect: (client) => this.connectClient(client),
      canConnect: labPolicy?.canConnect
    })
    this.debuggerChannel = new CdpDebuggerChannel(
      webContents,
      this.responder,
      this.sessions,
      () => this.client,
      () => this.stop(),
      holdPaint
    )
    this.debuggerChannel.onAccessibilityTree = (tree) => labPolicy?.guard?.sawTree(tree)
    this.navigation = new CdpPageNavigationCommands(
      webContents,
      this.responder,
      this.sessions,
      this.debuggerChannel
    )
    this.domFocusReplay = new CdpDomFocusReplay(webContents, this.responder, this.debuggerChannel)
    this.pageCapture = new CdpPageCaptureCommands(webContents, this.responder, holdPaint)
    this.input = new CdpPageInputCommands(
      webContents,
      this.responder,
      this.debuggerChannel,
      this.domFocusReplay,
      guardFocus,
      showAgentPointer,
      holdPaint
    )
  }

  /** Shows the agent cursor on the next node the helper resolves: its fill/check/select target. */
  pointAtNextNode(enabled: boolean): void {
    this.pointAtNextResolvedNode = enabled
  }

  async start(): Promise<string> {
    if (this.stopped) {
      throw new Error('CDP proxy has been stopped')
    }
    await this.debuggerChannel.attachDebugger()
    if (this.stopped || this.webContents.isDestroyed()) {
      await this.stop()
      throw new Error('CDP proxy has been stopped')
    }
    try {
      return await this.server.start()
    } catch (error) {
      this.debuggerChannel.detachDebugger()
      throw error
    }
  }

  private connectClient(ws: WebSocket): void {
    if (this.labPolicy?.canConnect() === false) {
      ws.terminate()
      return
    }
    this.closeClient()
    this.client = ws
    // Keep errors contained even after a replaced client's message listeners are detached.
    ws.on('error', () => ws.terminate())
    const onMessage = (data: WebSocket.RawData): void => {
      runUnderRemoteCliPageAdmission(this.webContents.id, () =>
        this.handleClientMessage(ws, data.toString())
      )
    }
    const onClose = (): void => {
      detach()
      if (this.client === ws) {
        this.clearClientState()
        this.client = null
        if (this.labClaimed) {
          void this.stop()
        }
      }
    }
    const detach = (): void => {
      ws.off('message', onMessage)
      ws.off('close', onClose)
      if (this.detachClientListeners === detach) {
        this.detachClientListeners = null
      }
    }
    this.detachClientListeners = detach
    ws.on('message', onMessage)
    ws.on('close', onClose)
  }

  async stop(): Promise<void> {
    if (this.stopped) {
      return
    }
    this.stopped = true
    this.labPolicy?.stopped()
    try {
      this.debuggerChannel.detachDebugger()
    } finally {
      this.closeClient()
      this.server.stop()
    }
  }

  getPort(): number {
    return this.server.port
  }

  getEndpoint(): string {
    return this.server.endpoint
  }

  private closeClient(): void {
    const client = this.client
    this.detachClientListeners?.()
    this.detachClientListeners = null
    this.client = null
    this.clearClientState()
    if (client) {
      this.responder.forgetClient(client)
    }
    if (this.labPolicy) {
      client?.terminate()
    } else {
      client?.close()
    }
  }

  private clearClientState(): void {
    // Never carry session, focus, or capture state across client replacement.
    this.debuggerChannel.clearClientState()
    this.domFocusReplay.clear()
    this.pageCapture.clear()
    this.sessions.clear()
  }

  private handleClientMessage(client: WebSocket, raw: string): void {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    const envelope = parseCdpClientCommand(parsed)
    if (!envelope.command) {
      if (envelope.invalidId !== null) {
        this.responder.sendError(envelope.invalidId, 'Invalid CDP request', client)
      }
      return
    }
    const clientId = envelope.command.id
    this.responder.recordRequestSessionId(client, clientId, envelope.command)
    // Refuse every step of a revoked helper, including reads.
    try {
      assertRemoteCliPageAccess(this.webContents.id)
    } catch (error) {
      this.responder.sendError(
        clientId,
        error instanceof Error ? error.message : String(error),
        client
      )
      return
    }
    // This socket only serves agents; a profile-wide cookie wipe signs the user out everywhere.
    const screened = screenAgentCdpCommand(envelope.command.method, envelope.command.params)
    if (screened.refusal !== null) {
      this.responder.sendError(clientId, screened.refusal, client)
      return
    }
    const msg = { ...envelope.command, params: screened.params }

    // agent-browser asks for the version on a connection of its own first, which uses nothing up.
    if (this.labPolicy && !this.labClaimed && msg.method !== 'Browser.getVersion') {
      this.labClaimed = true
      this.labPolicy.connected()
    }
    const effectiveSessionId = this.sessions.resolveDebuggerSessionId(msg.sessionId)
    const run = (): void => this.routeCommand(client, msg, effectiveSessionId)
    if (!this.labPolicy) {
      run()
      return
    }
    const { responder, debuggerChannel: page } = this
    const lab = { responder, client, page, guard: this.labPolicy.guard }
    runBrowserCdpLabCommand(lab, msg, effectiveSessionId, run)
  }

  private routeCommand(
    client: WebSocket,
    msg: NonNullable<CdpClientCommandParse['command']>,
    effectiveSessionId: string | undefined
  ): void {
    const clientId = msg.id
    if (this.discovery.handleCommand(client, clientId, msg)) {
      return
    }
    this.domFocusReplay.invalidateForMethod(msg.method, effectiveSessionId)
    // Acknowledge activation without taking the user's keyboard focus (#20595).
    if (msg.method === 'Page.bringToFront' || msg.method === 'Target.activateTarget') {
      this.responder.sendResult(clientId, {}, client)
      return
    }
    if (
      msg.method === 'DOM.resolveNode' &&
      this.pointAtNextResolvedNode &&
      effectiveSessionId === undefined
    ) {
      this.pointAtNextResolvedNode = false
      const { method, params = {}, sessionId } = msg
      void this.input
        .pointAtNode(params.backendNodeId)
        .then(() =>
          this.debuggerChannel.forwardCommand(client, clientId, method, params, sessionId)
        )
      return
    }
    this.elementCapture.observe(msg.method, msg.params, effectiveSessionId)
    if (msg.method === 'DOM.focus') {
      this.domFocusReplay.forwardDomFocus(client, clientId, msg.params ?? {}, effectiveSessionId)
      return
    }
    // Electron guest screenshots need a specialized path because raw CDP capture can hang.
    if (msg.method === 'Page.captureScreenshot') {
      void this.pageCapture.handleScreenshot(client, clientId, msg.params)
      return
    }
    // Native printToPDF replaces unsupported guest CDP printing.
    if (msg.method === 'Page.printToPDF') {
      void this.pageCapture.handlePrintToPdf(client, clientId, msg.params ?? {})
      return
    }
    // Other streams fall through to the debugger.
    if (msg.method === 'IO.read' && this.pageCapture.ownsHandle(msg.params ?? {})) {
      this.pageCapture.handleStreamRead(client, clientId, msg.params ?? {})
      return
    }
    if (msg.method === 'IO.close' && this.pageCapture.ownsHandle(msg.params ?? {})) {
      this.pageCapture.handleStreamClose(client, clientId, msg.params ?? {})
      return
    }
    // Root-session input needs guest routing; frame sessions already target their frame.
    if (
      msg.method.startsWith('Input.') &&
      this.input.handle(client, clientId, msg.method, msg.params ?? {}, effectiveSessionId)
    ) {
      return
    }
    // Process swaps lose lifecycle subscriptions that agent-browser needs for network idle.
    if (msg.method === 'Page.navigate' && !this.webContents.isDestroyed()) {
      void this.navigation.navigateWithLifecycle(client, clientId, msg.params ?? {}, msg.sessionId)
      return
    }
    // Reload natively because CDP reload can destroy guest targets during process swaps.
    if (msg.method === 'Page.reload' && !this.webContents.isDestroyed()) {
      void this.navigation.reloadWithLifecycle(client, clientId, msg.params ?? {}, msg.sessionId)
      return
    }
    // The guest debugger outlives this client, so nothing would resume workers or frames left waiting.
    if (msg.method === 'Target.setAutoAttach') {
      const params = { ...msg.params, waitForDebuggerOnStart: false }
      this.debuggerChannel.forwardCommand(client, clientId, msg.method, params, msg.sessionId)
      return
    }
    this.debuggerChannel.forwardCommand(
      client,
      clientId,
      msg.method,
      msg.params ?? {},
      msg.sessionId
    )
  }
}
