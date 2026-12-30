import { randomBytes } from 'node:crypto'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { admitCdpProxyRequest, verifyCdpProxyUpgrade } from './cdp-loopback-request-guard'

type CdpServerOptions = {
  discovery: (path: string, response: ServerResponse) => void
  connect: (socket: WebSocket) => void
  canConnect?: () => boolean
}

export class CdpLoopbackServer {
  private http: Server | null = null
  private wss: WebSocketServer | null = null
  private readonly token = randomBytes(32).toString('hex')
  private rejectStart: ((error: Error) => void) | null = null
  readonly options: CdpServerOptions
  port = 0

  constructor(options: CdpServerOptions) {
    this.options = options
  }

  get endpoint(): string {
    return `ws://127.0.0.1:${this.port}/${this.token}`
  }

  start(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.rejectStart = reject
      const http = createServer((request, response) => {
        const admission = admitCdpProxyRequest(request, this.port, this.token)
        if ('status' in admission || this.options.canConnect?.() === false) {
          response.writeHead('status' in admission ? admission.status : 403)
          response.end()
        } else {
          this.options.discovery(admission.path, response)
        }
      })
      this.http = http
      const wss = new WebSocketServer({
        server: http,
        maxPayload: this.options.canConnect ? 1024 * 1024 : 100 * 1024 * 1024,
        verifyClient: ({ req }, done) =>
          this.options.canConnect?.() === false
            ? done(false, 403)
            : verifyCdpProxyUpgrade(req, this.port, this.token, done)
      })
      this.wss = wss
      wss.on('connection', this.options.connect)
      const onListenError = (error: Error): void => {
        this.rejectStart = null
        this.stop()
        reject(error)
      }
      http.once('error', onListenError)
      http.listen(0, '127.0.0.1', () => {
        http.off('error', onListenError)
        const address = http.address()
        if (!address || typeof address === 'string') {
          onListenError(new Error('Failed to bind proxy server'))
          return
        }
        this.port = address.port
        this.rejectStart = null
        resolve(this.endpoint)
      })
    })
  }

  stop(): void {
    this.rejectStart?.(new Error('CDP proxy has been stopped'))
    this.rejectStart = null
    this.wss?.close()
    this.wss = null
    this.http?.close()
    this.http = null
  }
}
