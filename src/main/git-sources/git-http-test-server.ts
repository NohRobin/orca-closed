// A real Git server on localhost for tests: `git http-backend` behind Node's HTTP server.
import { spawn } from 'node:child_process'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

export type GitHttpTestServer = {
  url: string
  /** `user:password` every request must send, while set. */
  credential: string | null
  /** Sends every request here instead, while set. */
  redirect: string | null
  /** Holds each request for a path until it settles, while set. */
  hold: ((path: string) => Promise<void> | undefined) | null
  /** How many requests arrived. */
  requests: number
  close(): Promise<void>
}

function serve(root: string, request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const backend = spawn('git', ['http-backend'], {
    windowsHide: true,
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: '1',
      PATH_INFO: decodeURIComponent(url.pathname),
      QUERY_STRING: url.search.slice(1),
      REQUEST_METHOD: request.method,
      CONTENT_TYPE: request.headers['content-type'] ?? '',
      GIT_PROTOCOL: String(request.headers['git-protocol'] ?? ''),
      HTTP_CONTENT_ENCODING: String(request.headers['content-encoding'] ?? '')
    }
  })
  request.pipe(backend.stdin)
  backend.stdin.on('error', () => {})
  const chunks: Buffer[] = []
  backend.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
  backend.on('close', () => {
    const output = Buffer.concat(chunks)
    const end = output.indexOf('\r\n\r\n')
    for (const line of output.subarray(0, end).toString('latin1').split('\r\n')) {
      const [name = '', value = ''] = line.split(/:\s*/, 2)
      if (name.toLowerCase() === 'status') {
        response.statusCode = Number.parseInt(value, 10)
      } else if (name) {
        response.setHeader(name, value)
      }
    }
    response.end(output.subarray(end + 4))
  })
}

export async function startGitHttpTestServer(root: string, port = 0): Promise<GitHttpTestServer> {
  const server = createServer((request, response) => {
    handle.requests += 1
    if (handle.redirect) {
      response.writeHead(302, { location: `${handle.redirect}${request.url}` }).end()
      return
    }
    const sent = Buffer.from((request.headers.authorization ?? '').slice(6), 'base64').toString()
    if (handle.credential && sent !== handle.credential) {
      response.writeHead(401, { 'www-authenticate': 'Basic realm="Gitea"' }).end()
      return
    }
    void (async () => {
      await handle.hold?.(request.url ?? '/')
      serve(root, request, response)
    })()
  })
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  const address = server.address()
  const handle: GitHttpTestServer = {
    url: `http://localhost:${typeof address === 'object' ? address?.port : port}`,
    credential: null,
    redirect: null,
    hold: null,
    requests: 0,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
  return handle
}
