import type * as Os from 'node:os'
import { runInNewContext } from 'node:vm'
import { Window } from 'happy-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FillForm } from '../../../../shared/rpc-contract/browser/browser-form-params'
import type { BrowserFormStep } from '../../../../shared/rpc-contract/browser/browser-form-params'
import { CdpElementCapture } from '../../cdp/commands/cdp-element-capture'
import { AgentBrowserBridge } from '../agent-browser-bridge'
import {
  answerAgentBrowserCommands,
  mockBrowserManager,
  mockWebContents,
  overrideBridgeWebContentsLookup,
  resetAgentBrowserBridgeMocks
} from '../testing/agent-browser-bridge-test-harness'

const mocks = vi.hoisted(() => ({
  exec: vi.fn(),
  fromId: vi.fn(),
  exists: vi.fn(() => false),
  read: vi.fn(() => Buffer.from('')),
  stdin: new Array<string>(),
  proxies: new Array<{ elementCapture: CdpElementCapture }>()
}))
vi.mock('child_process', () => ({ execFile: mocks.exec }))
vi.mock('fs', () => ({
  existsSync: mocks.exists,
  readFileSync: mocks.read,
  accessSync: vi.fn(),
  chmodSync: vi.fn(),
  constants: { X_OK: 1 }
}))
vi.mock('os', async (original) => ({
  ...(await original<typeof Os>()),
  platform: () => 'darwin',
  arch: () => 'arm64'
}))
vi.mock('electron', () => ({
  app: { getPath: () => '/app', getAppPath: () => '/project', isPackaged: false },
  webContents: { fromId: mocks.fromId }
}))
vi.mock('../../cdp/transport/cdp-ws-proxy', () => ({
  CdpWsProxy: class {
    readonly elementCapture = new CdpElementCapture()
    constructor() {
      mocks.proxies.push(this)
    }
    async start() {
      return 'ws://127.0.0.1:9222'
    }
    async stop() {}
    getPort() {
      return 9222
    }
    pointAtNextNode() {}
  }
}))
overrideBridgeWebContentsLookup(AgentBrowserBridge.prototype, mocks.fromId)

const FORM = `
  <form>
    <input id="name"><input id="code">
    <select id="city"><option value="">-</option><option value="11">Seoul</option></select>
    <input id="agree" type="checkbox"><button id="send">Send</button>
  </form>`

const STEPS: BrowserFormStep[] = [
  { op: 'fill', element: '#name', value: 'Kim' },
  { op: 'select', element: '#city', value: 'Seoul' },
  { op: 'check', element: '#agree' },
  { op: 'fill', element: '#code', value: 'A-1' }
]

/** The real page functions on a real DOM; only Chromium's transport is stood in for. */
function openForm() {
  const window = new Window()
  const { document } = window
  document.body.innerHTML = FORM
  const captured = new Map<string, unknown>()
  const guest = mockWebContents(100, 'https://example.com/form')
  guest.debugger.sendCommand.mockImplementation(async (method, params) => {
    if (method !== 'Runtime.callFunctionOn') {
      return {}
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the bridge's own callFunctionOn params.
    const call = params as {
      objectId: string
      functionDeclaration: string
      arguments: { value: unknown }[]
    }
    const value: unknown = runInNewContext(`(${call.functionDeclaration}).apply(target, args)`, {
      target: captured.get(call.objectId),
      args: call.arguments.map((argument) => argument.value),
      Event: window.Event,
      JSON
    })
    return { result: { value } }
  })
  mocks.fromId.mockReturnValue(guest)
  answerAgentBrowserCommands(mocks.exec, mocks.stdin, (command, cb) => {
    if (command[0] !== 'get') {
      cb(null, JSON.stringify({ success: true, data: {} }), '')
      return
    }
    const selector = command[2] ?? ''
    const element = document.querySelector(selector)
    if (!element) {
      cb(null, JSON.stringify({ success: false, error: `Element not found: ${selector}` }), '')
      return
    }
    captured.set(selector, element)
    mocks.proxies
      .at(-1)
      ?.elementCapture.observe('Runtime.callFunctionOn', { objectId: selector }, undefined)
    cb(null, JSON.stringify({ success: true, data: { value: null } }), '')
  })
  const bridge = new AgentBrowserBridge(mockBrowserManager())
  bridge.setActiveTab(100)
  const read = (selector: string, key: string): unknown =>
    Reflect.get(document.querySelector(selector)!, key)
  const state = () => ({
    name: read('#name', 'value'),
    city: read('#city', 'value'),
    agree: read('#agree', 'checked'),
    code: read('#code', 'value')
  })
  return { bridge, document, guest, state }
}

beforeEach(() => {
  resetAgentBrowserBridgeMocks({
    webContentsFromIdMock: mocks.fromId,
    existsSyncMock: mocks.exists,
    readFileSyncMock: mocks.read,
    stdinWrites: mocks.stdin,
    cdpWsProxyInstances: mocks.proxies
  })
})

describe('fillForm', () => {
  it('sets every field without submitting', async () => {
    const { bridge, document, state } = openForm()
    const submitted = vi.fn()
    document.querySelector('form')!.addEventListener('submit', submitted)
    expect(await bridge.fillForm(STEPS, undefined, 'tab-1')).toEqual({
      filled: ['#name', '#city', '#agree', '#code'],
      total: 4
    })
    expect(state()).toEqual({ name: 'Kim', city: '11', agree: true, code: 'A-1' })
    expect(submitted).not.toHaveBeenCalled()
  })

  it.each<[string, BrowserFormStep]>([
    ['a missing element', { op: 'fill', element: '#gone', value: 'x' }],
    ['an unknown option', { op: 'select', element: '#city', value: 'Busan' }],
    ['a button', { op: 'check', element: '#send' }]
  ])('changes nothing when a later step names %s', async (_name, bad) => {
    const { bridge, state } = openForm()
    await expect(bridge.fillForm([STEPS[0], bad], undefined, 'tab-1')).rejects.toThrow(
      /^Nothing was filled\./
    )
    expect(state()).toEqual({ name: '', city: '', agree: false, code: '' })
  })

  it('leaves the remaining fields alone once a field makes the page navigate', async () => {
    const { bridge, document, guest, state } = openForm()
    document.querySelector('#city')!.addEventListener('change', () => {
      for (const [event, listener] of guest.on.mock.calls) {
        if (event === 'did-start-navigation') {
          listener({ isMainFrame: true, isSameDocument: false })
        }
      }
    })
    expect(await bridge.fillForm(STEPS, undefined, 'tab-1')).toMatchObject({
      filled: ['#name', '#city'],
      stopped: {
        element: '#agree',
        code: 'browser_page_changed',
        mayHaveChanged: false,
        notRun: ['#code']
      }
    })
    expect(state()).toMatchObject({ agree: false, code: '' })
  })

  it('stops at a field the page re-rendered and keeps the rest untouched', async () => {
    const { bridge, document, state } = openForm()
    const agree = document.querySelector('#agree')!
    document.querySelector('#name')!.addEventListener('input', () => {
      agree.replaceWith(agree.cloneNode())
    })
    expect(await bridge.fillForm(STEPS, undefined, 'tab-1')).toMatchObject({
      filled: ['#name', '#city'],
      stopped: { element: '#agree', mayHaveChanged: false, notRun: ['#code'] }
    })
    expect(state().code).toBe('')
  })

  it('reports an earlier field that a later one reset', async () => {
    const { bridge, document } = openForm()
    const name = document.querySelector('#name')!
    document.querySelector('#city')!.addEventListener('change', () => {
      Reflect.set(name, 'value', '')
    })
    expect(await bridge.fillForm(STEPS, undefined, 'tab-1')).toMatchObject({
      total: 4,
      mismatched: ['#name']
    })
  })
})

describe('FillForm params', () => {
  const parse = (steps: unknown, page: string | undefined = 'tab-1'): boolean =>
    FillForm.safeParse({ page, steps }).success

  it('accepts only field steps on a named page', () => {
    expect(parse(STEPS)).toBe(true)
    expect(FillForm.safeParse({ steps: STEPS }).success).toBe(false)
    expect(parse([{ op: 'click', element: '#send' }])).toBe(false)
    expect(parse([{ op: 'keypress', element: '#name', value: 'Enter' }])).toBe(false)
    expect(parse([STEPS[0], STEPS[0]])).toBe(false)
  })
})
