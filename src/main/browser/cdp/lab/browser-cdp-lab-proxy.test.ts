import { once } from 'node:events'
import WebSocket from 'ws'
import { expect, it, vi } from 'vitest'
import { runBrowserCdpLabCommand } from './browser-cdp-lab-command-policy'
import { BrowserCdpLabTargetGuard } from './browser-cdp-lab-target-guard'
import { CdpWsProxy } from '../transport/cdp-ws-proxy'
import {
  connect,
  createMockWebContents,
  getSendCommandMethods,
  mockAsWebContents,
  sendAndReceive
} from '../transport/cdp-ws-proxy-test-harness'

vi.mock('electron', () => ({ webContents: { fromId: vi.fn() } }))

function refusedHandshake(url: string): Promise<Error> {
  return new Promise((resolve, reject) => {
    const client = new WebSocket(url)
    client.once('error', resolve)
    client.once('open', () => {
      client.terminate()
      reject(new Error('The lab accepted a reused address'))
    })
  })
}

it('exposes one target, rejects cross-profile, browser and file commands, and closes its one-use socket', async () => {
  const guest = createMockWebContents()
  let connected = false
  const proxy = new CdpWsProxy(mockAsWebContents(guest), () => () => {}, undefined, undefined, {
    canConnect: () => !connected,
    connected: () => {
      connected = true
    },
    stopped: () => {}
  })
  const endpoint = await proxy.start()
  const probe = await connect(endpoint)
  await sendAndReceive(probe, { id: 1, method: 'Browser.getVersion' })
  const probeClosed = once(probe, 'close')
  probe.close()
  await probeClosed
  const client = await connect(endpoint)
  try {
    const discovery = await sendAndReceive(client, { id: 1, method: 'Target.getTargets' })
    expect(discovery).toMatchObject({
      result: { targetInfos: [{ targetId: 'orca-proxy-target' }] }
    })
    expect(await refusedHandshake(endpoint)).toHaveProperty(
      'message',
      'Unexpected server response: 403'
    )
    const refused = [
      { method: 'Storage.getCookies', params: { browserContextId: 'different-profile' } },
      { method: 'Network.getAllCookies' },
      { method: 'Target.attachToTarget', params: { targetId: 'different-tab' } },
      { method: 'Target.createTarget', params: { url: 'about:blank' } },
      { method: 'Target.sendMessageToTarget', params: { message: '{"method":"Browser.close"}' } },
      { method: 'Browser.close' },
      { method: 'Browser.setDownloadBehavior', params: { behavior: 'allow' } },
      { method: 'DOM.setFileInputFiles', params: { files: ['synthetic.txt'] } },
      { method: 'Page.navigate', params: { url: 'file:///synthetic.txt' } }
    ]
    for (const [i, command] of refused.entries()) {
      const reply = await sendAndReceive(client, { id: i + 2, ...command })
      expect(reply).toMatchObject({
        error: { message: 'This CDP command is not available in the lab.' }
      })
    }
    expect(getSendCommandMethods(guest)).toEqual(['Page.enable'])
    const closed = once(client, 'close')
    await proxy.stop()
    await closed
    await expect(refusedHandshake(endpoint)).resolves.toBeInstanceOf(Error)
  } finally {
    client.terminate()
    await proxy.stop()
  }
})

it('serializes pipelined lab commands behind async guard checks for both allow and refuse', async () => {
  const tree = (name: string) => ({
    nodes: [{ backendDOMNodeId: 7, role: { value: 'button' }, name: { value: name } }]
  })

  for (const [label, expected] of [
    ['Save', ['run:mousePressed', 'run:mouseReleased']],
    ['Approve', ['error:1', 'error:2']]
  ] as const) {
    const guard = new BrowserCdpLabTargetGuard()
    guard.begin('snapshot')
    guard.sawTree(tree('Save'))
    guard.begin('click')
    await guard.check('DOM.resolveNode', { backendNodeId: 7 }, async () => tree('Save'))

    let releaseCheck!: () => void
    const checkGate = new Promise<void>((resolve) => {
      releaseCheck = resolve
    })
    const events: string[] = []
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: stub WebSocket used only as a queue identity key.
    const client = {} as WebSocket
    const responder = {
      isActiveClient: (ws: WebSocket) => ws === client,
      sendError: (id: number) => events.push(`error:${id}`),
      sendResult: (id: number) => events.push(`result:${id}`)
    }
    const page = {
      sendDebuggerCommand: async () => {
        await checkGate
        return tree(label)
      }
    }
    const lab = {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal responder subset used by runBrowserCdpLabCommand.
      responder: responder as never,
      client,
      page,
      guard
    }

    runBrowserCdpLabCommand(
      lab,
      { id: 1, method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed' } },
      undefined,
      () => events.push('run:mousePressed')
    )
    runBrowserCdpLabCommand(
      lab,
      { id: 2, method: 'Input.dispatchMouseEvent', params: { type: 'mouseReleased' } },
      undefined,
      () => events.push('run:mouseReleased')
    )
    expect(events).toEqual([])

    releaseCheck()
    await vi.waitFor(() => {
      expect(events).toEqual(expected)
    })
  }
})

it('preserves pipelined mousePressed -> mouseReleased order over CdpWsProxy when guard checks are async', async () => {
  const tree = (name: string) => ({
    nodes: [{ backendDOMNodeId: 7, role: { value: 'button' }, name: { value: name } }]
  })
  const guard = new BrowserCdpLabTargetGuard()
  guard.begin('snapshot')
  guard.sawTree(tree('Save'))
  guard.begin('click')

  let releaseAxCheck!: () => void
  const axGate = new Promise<void>((resolve) => {
    releaseAxCheck = resolve
  })
  let axCalls = 0
  const forwardedInput: string[] = []
  const guest = createMockWebContents()
  Object.assign(guest.webContents, { isOffscreen: () => false })
  guest.webContents.debugger.sendCommand.mockImplementation(async (method, params) => {
    if (method === 'Accessibility.getPartialAXTree') {
      axCalls += 1
      if (axCalls === 2) {
        await axGate
      }
      return tree('Save')
    }
    if (method === 'Input.dispatchMouseEvent') {
      forwardedInput.push(String(params?.type))
    }
    return {}
  })

  const proxy = new CdpWsProxy(mockAsWebContents(guest), () => () => {}, undefined, undefined, {
    canConnect: () => true,
    connected: () => {},
    stopped: () => {},
    guard
  })
  const endpoint = await proxy.start()
  const client = await connect(endpoint)
  try {
    await sendAndReceive(client, { id: 1, method: 'DOM.resolveNode', params: { backendNodeId: 7 } })

    const replies = new Map<number, unknown>()
    const allReplies = new Promise<void>((resolve) => {
      client.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { id?: number }
        if (msg.id === 2 || msg.id === 3) {
          replies.set(msg.id, msg)
          if (replies.size === 2) {
            resolve()
          }
        }
      })
    })
    client.send(
      JSON.stringify({
        id: 2,
        method: 'Input.dispatchMouseEvent',
        params: { type: 'mousePressed' }
      })
    )
    client.send(
      JSON.stringify({
        id: 3,
        method: 'Input.dispatchMouseEvent',
        params: { type: 'mouseReleased' }
      })
    )
    await vi.waitFor(() => {
      expect(axCalls).toBe(2)
    })
    expect(forwardedInput).toEqual([])

    releaseAxCheck()
    await allReplies
    expect(replies.get(2)).toEqual({ id: 2, result: {} })
    expect(replies.get(3)).toEqual({ id: 3, result: {} })
    expect(forwardedInput).toEqual(['mousePressed', 'mouseReleased'])
  } finally {
    client.terminate()
    await proxy.stop()
  }
})
