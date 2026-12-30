import { once } from 'node:events'
import WebSocket from 'ws'
import { expect, it, vi } from 'vitest'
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
