import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { registerAppWindow } from '../window/app-window-registry'
import { installElectronProxyRequestGuard } from './electron-proxy-request-guard'
import { applyProxySettingsToSession, awaitProxySessionApplication } from './proxy-settings'

vi.mock('electron', () => ({
  app: { isPackaged: true, getAppPath: () => join(process.cwd(), 'sample install', 'app.asar') }
}))

type RequestGuard = (details: object, answer: (response: Electron.CallbackResponse) => void) => void

afterEach(() => {
  vi.useRealTimers()
})

it.each([
  ['resolve', 'fulfilled', {}],
  ['reject', 'rejected', { cancel: true }]
] as const)(
  'holds a request through a proxy edit queued as DIRECT settles (%s)',
  async (settle, status, expected) => {
    vi.useFakeTimers()
    const started = Promise.withResolvers<void>()
    const applying = Promise.withResolvers<void>()
    let guard!: RequestGuard
    const session = {
      resolveProxy: async () => 'DIRECT',
      setProxy: () => {
        started.resolve()
        return applying.promise
      },
      webRequest: {
        onBeforeRequest: (listener: RequestGuard) => {
          guard = listener
        }
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the guard only uses the proxy and webRequest surfaces above.
    installElectronProxyRequestGuard(session as unknown as Electron.Session)

    const direct = applyProxySettingsToSession(session, {}, { env: {} })
    const edit = awaitProxySessionApplication(session).then(() =>
      applyProxySettingsToSession(session, { httpProxyUrl: 'http://proxy.test:8080' })
    )
    const responses: Electron.CallbackResponse[] = []
    guard({}, (response) => responses.push(response))

    await direct
    await started.promise
    expect(responses).toEqual([])
    const result = Promise.allSettled([edit])
    applying[settle]()
    await vi.runAllTimersAsync()
    const [outcome] = await result
    expect(outcome.status).toBe(status)
    expect(responses).toEqual([expected])
  }
)

it('keeps only the registered packaged UI available while proxy setup stalls or fails', async () => {
  vi.useFakeTimers()
  const probe = Promise.withResolvers<string>()
  let guard!: RequestGuard
  const session = {
    resolveProxy: () => probe.promise,
    setProxy: async () => {},
    webRequest: {
      onBeforeRequest: (listener: RequestGuard) => {
        guard = listener
      }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only proxy and webRequest methods are used.
  installElectronProxyRequestGuard(session as unknown as Electron.Session)
  const root = pathToFileURL(join(app.getAppPath(), 'out', 'renderer')).href
  const url = `${root}/index.html`
  const frame = { url }
  const webContents = Object.assign(new EventEmitter(), {
    id: 1,
    mainFrame: frame,
    isDestroyed: () => false
  })
  const window = Object.assign(new EventEmitter(), { webContents, isDestroyed: () => false })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only registry identity and lifecycle events are used.
  registerAppWindow(window as unknown as Electron.BrowserWindow, { kind: 'main', restore: 'none' })
  try {
    const document = { method: 'GET', resourceType: 'mainFrame', url, webContents, frame }
    const asset = { ...document, resourceType: 'script', url: `${root}/assets/index-DpgHD3sP.js` }
    const external = { ...asset, url: 'https://example.invalid/script.js' }
    const check = (request: object): Electron.CallbackResponse[] => {
      const answers: Electron.CallbackResponse[] = []
      guard(request, (answer) => answers.push(answer))
      return answers
    }
    const applying = applyProxySettingsToSession(session, {}, { env: {} })
    const failure = expect(applying).rejects.toThrow('Proxy resolution timed out')
    const pending = check(external)
    expect(pending).toEqual([])
    expect(check(document)).toEqual([{}])
    expect(check(asset)).toEqual([{}])
    await vi.runAllTimersAsync()
    await failure
    expect(pending).toEqual([{ cancel: true }])
    expect(check(document)).toEqual([{}])
    expect(check(asset)).toEqual([{}])
    for (const request of [
      external,
      { ...document, webContents: undefined },
      { ...document, webContents: { id: 2, isDestroyed: () => false } },
      { ...document, url: `${root}/space.html` },
      { ...document, url: 'file://server/share/app.asar/out/renderer/index.html' },
      { ...asset, method: 'POST' },
      { ...asset, frame: { url } },
      { ...asset, url: `${root}/assets/../index-DpgHD3sP.js` },
      { ...asset, url: `${root}/assets/..%5cindex-DpgHD3sP.js` },
      { ...asset, url: `${root}/assets-evil/index-DpgHD3sP.js` }
    ]) {
      expect(check(request)).toEqual([{ cancel: true }])
    }
    frame.url = 'https://example.invalid/'
    expect(check(asset)).toEqual([{ cancel: true }])
    probe.resolve('DIRECT')
    await applyProxySettingsToSession(session, {}, { env: {} })
    expect(check(external)).toEqual([{}])
  } finally {
    window.emit('closed')
  }
})
