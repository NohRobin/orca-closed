import http from 'node:http'
import https from 'node:https'
import type { LookupFunction } from 'node:net'
import { isIP } from 'node:net'
import { NULL_BODY_STATUSES } from '../network/readable-web-body'
import { requestOverSocket } from './direct-socket-http'

export type PinnedEndpoint = { address: string }

function pinnedLookup(endpoints: PinnedEndpoint[]): LookupFunction {
  const addresses = endpoints.map(({ address }) => ({
    address,
    family: isIP(address.split('%')[0]) === 6 ? 6 : 4
  }))
  // Async like dns.lookup: tls.connect assumes the dial starts after it returns, so a sync
  // callback whose connect fails at once destroys the socket before any error listener exists.
  return (_hostname, options, callback) =>
    process.nextTick(() =>
      options.all
        ? callback(null, addresses)
        : callback(null, addresses[0].address, addresses[0].family)
    )
}

/** Connects only to the pre-validated addresses, and never through a proxy; URL host keeps Host/SNI, redirects are returned for the caller to re-validate. Without `endpoints` the name resolves as usual. */
export function fetchWithPinnedAddresses(
  url: string,
  init: Omit<RequestInit, 'body' | 'headers'> & { body?: string; headers?: Record<string, string> },
  endpoints: PinnedEndpoint[],
  ca?: readonly string[]
): Promise<Response> {
  const { signal, method = 'GET', headers, body } = init
  if (signal?.aborted) {
    return Promise.reject(signal.reason)
  }
  const target = new URL(url)
  if ('bun' in process.versions) {
    const addresses = endpoints.map(({ address }) => address)
    return requestOverSocket(target, {
      method,
      headers,
      body,
      addresses,
      ca,
      signal: signal ?? undefined
    })
  }
  const client = target.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const request = client.request(
      target,
      {
        agent: false,
        method,
        ...(headers ? { headers } : {}),
        ...(endpoints.length > 0 ? { lookup: pinnedLookup(endpoints) } : {}),
        ...(ca ? { ca: [...ca] } : {}),
        ...(signal ? { signal } : {})
      },
      (response) => {
        try {
          resolve(toResponse(response, request))
        } catch (error) {
          response.destroy()
          request.destroy()
          reject(error)
        }
      }
    )
    request.on('error', reject)
    request.end(body)
  })
}

function toResponse(response: http.IncomingMessage, request: http.ClientRequest): Response {
  const headers = new Headers()
  for (const [key, value] of Object.entries(response.headers)) {
    if (value !== undefined) {
      headers.set(key, Array.isArray(value) ? value.join(', ') : value)
    }
  }
  const status = response.statusCode ?? 0
  if (status >= 300 && status < 400) {
    response.destroy()
    return new Response(null, { headers, status })
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      response.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))
      response.on('end', () => controller.close())
      response.on('error', (error) => controller.error(error))
    },
    cancel: () => {
      response.destroy()
      request.destroy()
    }
  })
  return new Response(NULL_BODY_STATUSES.has(status) ? null : body, { headers, status })
}
