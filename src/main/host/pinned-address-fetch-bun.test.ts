// Bun's own HTTP client has followed HTTP_PROXY whatever the caller asked, so this runs a real Bun
// started behind a proxy. ORCAD_BUN_EXECUTABLE names another build to try, as in the orcad build.
import { execFile } from 'node:child_process'
import { createServer, type RequestListener, type Server } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { createRequire } from 'node:module'
import { createServer as createSocketServer, type AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createSelfSignedCertForHost } from '../network/node-env-proxy-fetch.test-fixture'

const bun =
  process.env.ORCAD_BUN_EXECUTABLE ??
  join(dirname(createRequire(import.meta.url).resolve('bun/package.json')), 'bin', 'bun.exe')
const HOST = 'models.example.com'
const { key, cert } = createSelfSignedCertForHost(HOST)

const proxied: string[] = []
const received: string[] = []
const servers: { close(): unknown }[] = []
let proxy = ''
let web = 0
let secure = 0
let raw = 0

async function portOf(server: Server | ReturnType<typeof createSocketServer>): Promise<number> {
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a server listening on a TCP port has an AddressInfo.
  return (server.address() as AddressInfo).port
}

const RAW: Record<string, string> = {
  '/chunked':
    'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3;x=1\r\nabc\r\n2\r\nde\r\n0\r\n\r\n',
  '/until-close': 'HTTP/1.1 200 OK\r\n\r\nabcde',
  '/interim': 'HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok',
  '/redirect': 'HTTP/1.1 307 Moved\r\nLocation: http://8.8.8.8/\r\nContent-Length: 0\r\n\r\n',
  '/cut': 'HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\nabc',
  '/cut-chunk': 'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n9\r\nabc',
  '/junk-chunk': 'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabcJUNK\r\n0\r\n\r\n',
  '/stalls': 'HTTP/1.1 200 OK\r\n\r\nabc',
  '/no-http': 'nonsense\r\n\r\n'
}

beforeAll(async () => {
  const answer: RequestListener = (request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const { host, authorization } = request.headers
      received.push(
        [request.method, request.url, host?.split(':')[0], authorization, body].join(' ')
      )
      response.end('answer')
    })
  }
  const outside = createServer((request, response) => {
    proxied.push(`${request.method} ${request.url}`)
    response.end('proxy')
  }).on('connect', (request, socket) => {
    proxied.push(`CONNECT ${request.url}`)
    socket.on('error', () => undefined).destroy()
  })
  proxy = `http://127.0.0.1:${await portOf(outside)}`
  web = await portOf(createServer(answer))
  secure = await portOf(createSecureServer({ key, cert }, answer))
  raw = await portOf(
    createSocketServer((socket) => {
      socket.on('error', () => undefined)
      socket.once('data', (bytes) => {
        const path = bytes.toString('latin1').split(' ')[1]!
        const text = RAW[path]
        // Without an answer the request hangs until it's aborted.
        if (path === '/stalls') {
          socket.write(text!)
        } else if (text) {
          socket.end(text)
        }
      })
    })
  )
})

afterAll(() => {
  for (const server of servers) {
    server.close()
  }
})

type Case = { url: string; pinned: boolean; ca: boolean }

/** What each case came to in a Bun whose whole environment points at the proxy. */
async function inBun(cases: Case[]): Promise<string[]> {
  const code = `
    const { fetchWithPinnedAddresses } = await import(${JSON.stringify(
      pathToFileURL(join(import.meta.dirname, 'pinned-address-fetch.ts')).href
    )})
    const { cases, cert } = JSON.parse(process.env.CASES)
    const results = []
    for (const { url, pinned, ca } of cases) {
      try {
        const response = await fetchWithPinnedAddresses(
          url,
          { method: 'POST', body: '위키 내용', headers: { authorization: 'Bearer key', 'content-length': '13' }, signal: AbortSignal.timeout(1500) },
          pinned ? [{ address: '127.0.0.1' }] : [],
          ca ? [cert] : undefined
        )
        results.push(response.status + ' ' + (await response.text()))
      } catch (error) {
        results.push('failed')
      }
    }
    process.stdout.write(JSON.stringify(results))
    process.exit()`
  const names = ['HTTP_PROXY', 'http_proxy', 'HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']
  const { stdout } = await promisify(execFile)(bun, ['-e', code], {
    env: {
      ...process.env,
      ...Object.fromEntries(names.map((name) => [name, proxy])),
      NO_PROXY: '',
      no_proxy: '',
      CASES: JSON.stringify({ cases, cert })
    }
  })
  return JSON.parse(stdout)
}

// Starts a Bun of its own, which compiles the sources first.
it('sends a request straight to the pinned address, never through the environment proxy', async () => {
  const results = await inBun([
    { url: `http://${HOST}:${web}/named`, pinned: true, ca: false },
    { url: `http://127.0.0.1:${web}/address`, pinned: false, ca: false },
    { url: `https://${HOST}:${secure}/secure`, pinned: true, ca: true }
  ])
  expect(proxied).toEqual([])
  expect(results).toEqual(['200 answer', '200 answer', '200 answer'])
  expect(received).toEqual([
    `POST /named ${HOST} Bearer key 위키 내용`,
    `POST /address 127.0.0.1 Bearer key 위키 내용`,
    `POST /secure ${HOST} Bearer key 위키 내용`
  ])
}, 20_000)

// Starts a Bun of its own, which compiles the sources first.
it('refuses a certificate it does not know or that is for another host', async () => {
  received.length = 0
  expect(
    await inBun([
      { url: `https://${HOST}:${secure}/unknown`, pinned: true, ca: false },
      { url: `https://other.example.com:${secure}/other`, pinned: true, ca: true },
      { url: `https://127.0.0.1:${secure}/address`, pinned: false, ca: true }
    ])
  ).toEqual(['failed', 'failed', 'failed'])
  expect(received).toEqual([])
}, 20_000)

// Starts a Bun of its own, which compiles the sources first.
it('reads each way a body can end, and fails for one that was cut off', async () => {
  const paths = [...Object.keys(RAW), '/hangs']
  const cases = paths.map((path) => ({
    url: `http://${HOST}:${raw}${path}`,
    pinned: true,
    ca: false
  }))
  const results = await inBun(cases)
  expect(Object.fromEntries(paths.map((path, index) => [path, results[index]]))).toEqual({
    '/chunked': '200 abcde',
    '/until-close': '200 abcde',
    '/interim': '200 ok',
    '/redirect': '307 ',
    '/cut': 'failed',
    '/cut-chunk': 'failed',
    '/junk-chunk': 'failed',
    '/stalls': 'failed',
    '/no-http': 'failed',
    '/hangs': 'failed'
  })
}, 20_000)
