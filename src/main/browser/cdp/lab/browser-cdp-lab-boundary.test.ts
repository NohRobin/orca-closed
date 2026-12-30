import { beforeEach, expect, it, vi } from 'vitest'
import type { Session } from 'electron'
import { importCookiesFromFile } from '../../cookies/imports/import-cookie-file'
import { applyBrowserSessionProxies } from '../../sessions/proxy/browser-session-proxy'
import {
  allowsBrowserCdpLabNavigation,
  allowsBrowserCdpLabRequest,
  markBrowserCdpLabSession
} from './browser-cdp-lab-session-policy'

vi.mock('electron', () => ({
  app: {},
  ipcMain: { on: () => {} },
  session: { fromPartition: () => lab },
  webContents: {}
}))

let lab: Session
let turnOff: () => void
beforeEach(() => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the policy only uses the session as a key.
  lab = {} as Session
  turnOff = markBrowserCdpLabSession(lab)
})

it.each([
  'http://127.0.0.1:3000/',
  'https://localhost:8443/a?b#c',
  'http://LOCALHOST/',
  'http://[::1]:5173/'
])('opens %s, and nothing once turned off', (url) => {
  expect(allowsBrowserCdpLabNavigation(lab, url)).toBe(true)
  turnOff()
  expect(allowsBrowserCdpLabNavigation(lab, url)).toBe(false)
  expect(allowsBrowserCdpLabRequest(lab, url)).toBe(false)
})

it.each([
  'https://erp.company.example/',
  'http://localhost.company.example/',
  'http://127.0.0.1.company.example/',
  'http://localhost@company.example/',
  'http://192.168.0.10/',
  'http://0.0.0.0/',
  'file:///etc/hosts',
  'file://localhost/etc/hosts',
  'blob:http://localhost/1',
  'data:text/html,x',
  'not a url'
])('never opens %s', (url) => {
  expect(allowsBrowserCdpLabNavigation(lab, url)).toBe(false)
  expect(allowsBrowserCdpLabRequest(lab, url)).toBe(false)
})

it('lets a page reach its own reload socket, but not open it as a page', () => {
  expect(allowsBrowserCdpLabRequest(lab, 'ws://localhost:5173/')).toBe(true)
  expect(allowsBrowserCdpLabRequest(lab, 'wss://company.example/')).toBe(false)
  expect(allowsBrowserCdpLabNavigation(lab, 'ws://localhost:5173/')).toBe(false)
})

it('takes no cookies from a file', async () => {
  await expect(importCookiesFromFile('missing.json', 'cdp-lab-1')).resolves.toEqual({
    ok: false,
    reason: '직접 연결 실험실 프로필에는 쿠키를 가져올 수 없습니다.'
  })
})

it('keeps its own proxy when the proxy setting of the app changes', async () => {
  let proxy: unknown = 'its own'
  Object.assign(lab, { setProxy: async (next: unknown) => (proxy = next) })
  await applyBrowserSessionProxies(
    [{ id: 'cdp-lab-1', partition: 'cdp-lab-1', scope: 'isolated', label: '', source: null }],
    { httpProxyUrl: 'http://proxy.company.example:8080' }
  )
  expect(proxy).toBe('its own')
})
