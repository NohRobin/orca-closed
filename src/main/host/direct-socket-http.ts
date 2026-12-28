// One HTTP/1.1 exchange over a socket of its own. Bun's HTTP clients have sent requests through
// HTTP_PROXY whatever the caller asked (1.3 does); a socket goes only where it's told.
import { connect, isIP, type Socket } from 'node:net'
import { checkServerIdentity, connect as connectSecurely, TLSSocket } from 'node:tls'
import { NULL_BODY_STATUSES } from '../network/readable-web-body'

const MAX_LINE_BYTES = 64 * 1024
const MAX_HEADER_LINES = 256

export type DirectSocketRequest = {
  method: string
  headers?: Record<string, string>
  body?: string
  /** Tried in turn; the URL's own host when empty. */
  addresses: readonly string[]
  ca?: readonly string[]
  signal?: AbortSignal
}

const brokenOff = (): Error =>
  Object.assign(new Error('The server closed the connection early'), { code: 'ECONNRESET' })
const notHttp = (): Error =>
  Object.assign(new Error('The server did not answer in HTTP/1.1'), { code: 'EPROTO' })

class SocketReader {
  private held: Buffer = Buffer.alloc(0)
  private readonly chunks: AsyncIterator<Buffer>

  constructor(socket: Socket) {
    this.chunks = socket[Symbol.asyncIterator]()
  }

  private async more(): Promise<boolean> {
    const { done, value } = await this.chunks.next()
    if (done) {
      return false
    }
    this.held = this.held.length > 0 ? Buffer.concat([this.held, value]) : value
    return true
  }

  async line(): Promise<string> {
    for (;;) {
      const end = this.held.indexOf('\r\n')
      if (end !== -1) {
        const line = this.held.toString('latin1', 0, end)
        this.held = this.held.subarray(end + 2)
        return line
      }
      if (this.held.length > MAX_LINE_BYTES) {
        throw notHttp()
      }
      if (!(await this.more())) {
        throw brokenOff()
      }
    }
  }

  /** The next bytes, `limit` at most; null once the server has closed. */
  async some(limit: number): Promise<Buffer | null> {
    if (this.held.length === 0 && !(await this.more())) {
      return null
    }
    const bytes = this.held.subarray(0, limit)
    this.held = this.held.subarray(bytes.length)
    return bytes
  }

  async *exactly(count: number): AsyncGenerator<Buffer> {
    for (let left = count; left > 0;) {
      const bytes = await this.some(left)
      if (!bytes) {
        throw brokenOff()
      }
      left -= bytes.length
      yield bytes
    }
  }
}

const hostOf = (url: URL): string => url.hostname.replace(/^\[|\]$/g, '')

function openSocket(url: URL, address: string | undefined, ca?: readonly string[]): Socket {
  const secure = url.protocol === 'https:'
  const host = hostOf(url)
  const to = { host: address ?? host, port: Number(url.port) || (secure ? 443 : 80) }
  return secure
    ? connectSecurely({
        ...to,
        // The certificate has to be for the URL's host, whichever address was dialed.
        ...(isIP(host) ? {} : { servername: host }),
        ...(ca ? { ca: [...ca] } : {})
      })
    : connect(to)
}

async function connected(socket: Socket, url: URL): Promise<void> {
  const secure = url.protocol === 'https:'
  await new Promise<void>((resolve, reject) => {
    socket.once(secure ? 'secureConnect' : 'connect', resolve)
    socket.once('error', reject)
    socket.once('close', () => reject(brokenOff()))
  })
  if (secure) {
    // Bun 1.3 leaves out this check when the host is an IP address.
    const mismatch =
      socket instanceof TLSSocket && socket.authorized
        ? checkServerIdentity(hostOf(url), socket.getPeerCertificate())
        : Object.assign(new Error('The certificate is not trusted'), {
            code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
          })
    if (mismatch) {
      throw mismatch
    }
  }
}

async function readHead(reader: SocketReader): Promise<{ status: number; headers: Headers }> {
  for (;;) {
    const status = Number(/^HTTP\/1\.[01] (\d{3})(?: |$)/.exec(await reader.line())?.[1])
    if (!status) {
      throw notHttp()
    }
    const headers = new Headers()
    let lines = 0
    for (let line = await reader.line(); line; line = await reader.line()) {
      const colon = line.indexOf(':')
      if (colon <= 0 || (lines += 1) > MAX_HEADER_LINES) {
        throw notHttp()
      }
      headers.append(line.slice(0, colon), line.slice(colon + 1).trim())
    }
    if (status >= 200) {
      return { status, headers }
    }
  }
}

async function* bodyOf(reader: SocketReader, headers: Headers): AsyncGenerator<Buffer> {
  const encoding = headers.get('transfer-encoding')
  const length = headers.get('content-length')
  if (encoding !== null) {
    if (encoding.trim().toLowerCase() !== 'chunked') {
      throw notHttp()
    }
    for (;;) {
      const [size = ''] = (await reader.line()).split(';')
      if (!/^[\da-f]{1,8}$/i.test(size.trim())) {
        throw notHttp()
      }
      const count = Number.parseInt(size, 16)
      if (count === 0) {
        // Trailers, if any, say nothing about the body.
        return
      }
      yield* reader.exactly(count)
      if (await reader.line()) {
        throw notHttp()
      }
    }
  }
  if (length !== null) {
    if (!/^\d{1,15}$/.test(length)) {
      throw notHttp()
    }
    yield* reader.exactly(Number(length))
    return
  }
  for (let bytes = await reader.some(Infinity); bytes; bytes = await reader.some(Infinity)) {
    yield bytes
  }
}

export async function requestOverSocket(
  url: URL,
  { method, headers = {}, body = '', addresses, ca, signal }: DirectSocketRequest
): Promise<Response> {
  let socket: Socket | undefined
  const abort = (): void => void socket?.destroy()
  const failureOf = (error: unknown): unknown => (signal?.aborted ? signal.reason : error)
  const finish = (): void => {
    signal?.removeEventListener('abort', abort)
    socket?.destroy()
  }
  signal?.addEventListener('abort', abort)
  try {
    let failure: unknown
    for (const address of addresses.length > 0 ? addresses : [undefined]) {
      signal?.throwIfAborted()
      const dialed = openSocket(url, address, ca)
      socket = dialed
      try {
        await connected(dialed, url)
        failure = undefined
        break
      } catch (error) {
        dialed.destroy()
        failure = error
      }
    }
    if (failure || !socket) {
      throw failure
    }
    socket.on('error', () => undefined)
    const reader = new SocketReader(socket)
    const sent = new Headers(headers)
    sent.set('host', url.host)
    sent.set('connection', 'close')
    sent.set('content-length', String(Buffer.byteLength(body)))
    const head = [...sent].map(([name, value]) => `${name}: ${value}\r\n`).join('')
    socket.write(`${method} ${url.pathname}${url.search} HTTP/1.1\r\n${head}\r\n${body}`)
    const answer = await readHead(reader)
    const redirected = answer.status >= 300 && answer.status < 400
    if (redirected || NULL_BODY_STATUSES.has(answer.status)) {
      finish()
      return new Response(null, answer)
    }
    const chunks = bodyOf(reader, answer.headers)
    return new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const { done, value } = await chunks.next()
            // An aborted socket ends like a finished one, so the body may be cut short.
            signal?.throwIfAborted()
            if (done) {
              finish()
              controller.close()
            } else {
              controller.enqueue(new Uint8Array(value))
            }
          } catch (error) {
            finish()
            controller.error(failureOf(error))
          }
        },
        cancel: finish
      }),
      answer
    )
  } catch (error) {
    finish()
    throw failureOf(error)
  }
}
