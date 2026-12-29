import { remoteRuntimeClientCapabilities } from '../../../src/shared/remote-runtime/remote-runtime-client-capabilities'
const OBSERVER_CLIENT_CAPABILITIES = remoteRuntimeClientCapabilities([])
import { pairedRuntimeConnectionFromOffer } from '../../../src/shared/remote-runtime/pairing/paired-runtime-connection'
import { decodePairingOffer } from '../../../src/shared/remote-runtime/pairing/pairing'
import type { PairingOffer } from '../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { sendRemoteRuntimeRequestOnSocket } from '../../../src/shared/remote-runtime/requests/remote-runtime-request-socket'
import { subscribeRemoteRuntimeTransport } from '../../../src/shared/remote-runtime/requests/remote-runtime-subscription-transport'
import type {
  RemoteRuntimeTransportSubscription,
  RemoteRuntimeTransportSubscriptionCallbacks
} from '../../../src/shared/remote-runtime/requests/remote-runtime-subscription-contract'
import type { RuntimeRpcResponse } from '../../../src/shared/remote-runtime/rpc/runtime-rpc-envelope'
import { openRemoteRuntimePassthroughSocket } from '../../../src/shared/remote-runtime/remote-runtime-passthrough-socket'
import type { RuntimeCapability } from '../../../src/shared/remote-runtime/protocol/protocol-version'
import {
  decodeBrowserScreencastFrame,
  type BrowserScreencastFrame
} from '../../../src/shared/browser/screencast/browser-screencast-protocol'
import {
  decodeTerminalStreamFrame,
  decodeTerminalStreamText,
  TerminalStreamOpcode
} from '../../../src/shared/terminal/stream/terminal-stream-protocol'
import type { RuntimeDesktopPairingOffer } from './paired-electron-client'

const DEFAULT_TIMEOUT_MS = 15_000

// A second paired client that only watches the host; per-request sockets reach restarted hosts, but subscriptions do not reconnect.
export type PairedObserverClient = {
  /** Raw response, for asserting a refusal. */
  request: <T>(
    method: string,
    params?: unknown,
    timeoutMs?: number
  ) => Promise<RuntimeRpcResponse<T>>
  /** Result of a call that must succeed; throws with the host's error code otherwise. */
  call: <T>(method: string, params?: unknown, timeoutMs?: number) => Promise<T>
  subscribe: <T>(
    method: string,
    params: unknown,
    callbacks: RemoteRuntimeTransportSubscriptionCallbacks<T>,
    timeoutMs?: number
  ) => Promise<RemoteRuntimeTransportSubscription>
  /** One persistent socket; needed for streams and `executionHost`. */
  openSocket: () => Promise<PairedObserverSocket>
  /** Closes every subscription and socket this client opened. */
  dispose: () => void
}

/** Raw frames over one authenticated socket. */
export type PairedObserverSocket = {
  token: string
  frames: {
    id?: string
    ok?: boolean
    result?: unknown
    error?: { code: string; message?: string }
  }[]
  /** Terminal output text per stream id, decoded from binary frames. */
  output: Map<number, string>
  screencastFrames: BrowserScreencastFrame[]
  send: (id: string, method: string, params: unknown, executionHost?: string) => void
  /** Resolves the moment `text` appears in the stream's output, so callers can time an echo. */
  waitForOutput: (streamId: number, text: string, timeoutMs: number) => Promise<void>
  close: () => void
}

/** `capabilities` defaults to this build's; a mixed-version test passes a released client's. */
export function pairObserverClient(
  offer: RuntimeDesktopPairingOffer,
  capabilities: readonly RuntimeCapability[] = OBSERVER_CLIENT_CAPABILITIES
): PairedObserverClient {
  const pairing = decodePairingOffer(offer.pairingUrl)
  const connection = pairedRuntimeConnectionFromOffer(pairing)
  const open = new Set<{ close: () => void }>()
  const request = <T>(
    method: string,
    params: unknown = {},
    timeoutMs = DEFAULT_TIMEOUT_MS
  ): Promise<RuntimeRpcResponse<T>> =>
    sendRemoteRuntimeRequestOnSocket<T>(
      connection,
      method,
      params,
      timeoutMs,
      undefined,
      undefined,
      undefined,
      capabilities,
      undefined,
      undefined
    )
  return {
    request,
    call: async <T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> => {
      const response = await request<T>(method, params, timeoutMs)
      if (!response.ok) {
        throw new Error(`${method} failed: ${response.error.code}: ${response.error.message}`)
      }
      return response.result
    },
    subscribe: async (method, params, callbacks, timeoutMs = DEFAULT_TIMEOUT_MS) => {
      const subscription = await subscribeRemoteRuntimeTransport(
        connection,
        method,
        params,
        timeoutMs,
        callbacks,
        { clientCapabilities: capabilities }
      )
      open.add(subscription)
      return subscription
    },
    openSocket: async () => {
      const socket = await openPairedSocket(pairing, capabilities)
      open.add(socket)
      return socket
    },
    dispose: () => {
      for (const subscription of open) {
        subscription.close()
      }
      open.clear()
    }
  }
}

/** A persistent socket for `pairing` speaking this build's capabilities by default. */
export async function openPairedSocket(
  pairing: PairingOffer,
  capabilities: readonly RuntimeCapability[] = OBSERVER_CLIENT_CAPABILITIES
): Promise<PairedObserverSocket> {
  const frames: PairedObserverSocket['frames'] = []
  const output = new Map<number, string>()
  const screencastFrames: BrowserScreencastFrame[] = []
  const waiters = new Set<() => void>()
  const socket = await openRemoteRuntimePassthroughSocket(
    pairedRuntimeConnectionFromOffer(pairing),
    capabilities,
    {
      onText: (plaintext) => frames.push(JSON.parse(plaintext)),
      onBinary: (bytes) => {
        const screencast = decodeBrowserScreencastFrame(bytes)
        if (screencast) {
          screencastFrames.push(screencast)
          return
        }
        const frame = decodeTerminalStreamFrame(bytes)
        if (frame?.opcode === TerminalStreamOpcode.Output) {
          const text = decodeTerminalStreamText(frame.payload)
          output.set(frame.streamId, (output.get(frame.streamId) ?? '') + text)
          for (const check of waiters) {
            check()
          }
        }
      },
      onClose: () => {}
    },
    { timeoutMs: DEFAULT_TIMEOUT_MS }
  )
  return {
    token: pairing.deviceToken,
    frames,
    output,
    screencastFrames,
    send: (id, method, params, executionHost) =>
      void socket.send(
        JSON.stringify({ id, deviceToken: pairing.deviceToken, method, params, executionHost })
      ),
    waitForOutput: (streamId, text, timeoutMs) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(check)
          reject(new Error(`stream ${streamId} never printed ${text}`))
        }, timeoutMs)
        const check = (): void => {
          if (output.get(streamId)?.includes(text)) {
            clearTimeout(timer)
            waiters.delete(check)
            resolve()
          }
        }
        waiters.add(check)
        check()
      }),
    close: () => socket.close()
  }
}
