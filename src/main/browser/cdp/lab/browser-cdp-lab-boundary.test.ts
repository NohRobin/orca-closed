import { beforeEach, expect, it, vi } from 'vitest'
import type { Session } from 'electron'
import { importCookiesFromFile } from '../../cookies/imports/import-cookie-file'
import { applyBrowserSessionProxies } from '../../sessions/proxy/browser-session-proxy'
import { parseBrowserCdpLabAddress } from '../../../../shared/browser/runtime/browser-cdp-lab'
import { BrowserSessionProfileMap } from '../../sessions/profiles/browser-session-profile-map'
import {
  allowsBrowserCdpLabNavigation,
  allowsBrowserCdpLabRequest,
  blockedBrowserCdpLabAddresses,
  markBrowserCdpLabSession,
  replaceBrowserCdpLabAddresses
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
  replaceBrowserCdpLabAddresses([])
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

it.each([
  ['http://10.20.30.40:8080', 'http://10.20.30.40:8080/'],
  ['10.20.30.40:8080/login?next=1', 'http://10.20.30.40:8080/'],
  [' HTTPS://Dev.Company.Example ', 'https://dev.company.example:443/'],
  ['http://[fd00::12]:3000', 'http://[fd00::12]:3000/'],
  ['https://dev.company.example/items?tags=a,evil.example', 'https://dev.company.example/'],
  ['http://dev.company.example/a,b', 'http://dev.company.example/']
])('opens what a person typed as %s, and nothing once withdrawn', (typed, url) => {
  const input = parseBrowserCdpLabAddress(typed)
  replaceBrowserCdpLabAddresses('address' in input ? [input.address] : [])
  expect(allowsBrowserCdpLabNavigation(lab, url)).toBe(true)
  expect(allowsBrowserCdpLabRequest(lab, url.replace('http', 'ws'))).toBe(true)
  replaceBrowserCdpLabAddresses([])
  expect(allowsBrowserCdpLabNavigation(lab, url)).toBe(false)
  expect(allowsBrowserCdpLabRequest(lab, url)).toBe(false)
})

it.each([
  'https://dev.company.example:8080/',
  'http://dev.company.example/',
  'http://dev.company.example:8081/',
  'http://dev.company.example.:8080/',
  'http://a.dev.company.example:8080/',
  'http://dev.company.example.evil.example:8080/',
  'http://dev.company.example:8080@evil.example/',
  'http://xdev.company.example:8080/',
  'wss://dev.company.example:8080/'
])('does not open %s for an allowed address that only looks like it', (url) => {
  replaceBrowserCdpLabAddresses(['http://dev.company.example:8080'])
  expect(allowsBrowserCdpLabRequest(lab, url, 7)).toBe(false)
  expect(blockedBrowserCdpLabAddresses(lab, 7)).toEqual([
    new URL(url.replace('wss', 'https')).origin
  ])
})

// The list also becomes proxy bypass rules, where these would open more than one address.
it.each([
  '*',
  'http://*',
  'http://*.company.example',
  '.company.example',
  '10.0.0.0/8',
  '10.0.0.1;*',
  '<local>',
  'http://0.0.0.0:8080',
  'http://[::]:8080',
  'http://user:pass@10.0.0.1',
  'file:///etc/hosts',
  'ftp://10.0.0.1',
  'javascript:alert(1)',
  ''
])('takes no address from %j', (typed) => {
  expect(parseBrowserCdpLabAddress(typed)).toEqual({ problem: 'invalid' })
})

it.each([
  'http://10.0.0.1,http://10.0.0.2',
  '10.0.0.1:8080,10.0.0.2:8080',
  'http://dev.company.example/,evil.example',
  'http://dev.company.example/a,https://evil.example',
  'dev.company.example,'
])('tells a person that %j is several addresses instead of taking one', (typed) => {
  expect(parseBrowserCdpLabAddress(typed)).toEqual({ problem: 'comma-list' })
})

it('never lends its profile to a page routed through another computer', () => {
  const profiles = new BrowserSessionProfileMap()
  for (const id of ['cdp-lab-1', 'usual']) {
    profiles.set(id, { id, partition: id, scope: 'isolated', label: '', source: null })
  }
  expect(profiles.canRoute('cdp-lab-1')).toBe(false)
  expect(profiles.canRoute('usual')).toBe(true)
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
