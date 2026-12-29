import { connect } from 'node:net'

const CONNECT_TIMEOUT_MS = 5_000

function opensConnection(url: string, signal: AbortSignal): Promise<boolean> {
  const { hostname, port, protocol } = new URL(url)
  return new Promise((resolve) => {
    const socket = connect({
      host: hostname.replace(/^\[|\]$/g, ''),
      port: Number(port) || (protocol === 'https:' ? 443 : 80)
    })
    const settle = (reached: boolean): void => {
      signal.removeEventListener('abort', stop)
      socket.destroy()
      resolve(reached)
    }
    const stop = (): void => settle(false)
    signal.addEventListener('abort', stop, { once: true })
    socket.setTimeout(CONNECT_TIMEOUT_MS, stop)
    socket.once('connect', () => settle(true))
    socket.once('error', stop)
  })
}

const PROXY_KEYS = new Set(['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'])

/** False only when an address certainly refuses: behind a proxy the CLI's own run decides.
 *  `urls` must already have passed the internal address guard. */
export async function modelAddressAnswers(
  urls: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  signal: AbortSignal
): Promise<boolean> {
  signal.throwIfAborted()
  if (Object.entries(env).some(([key, value]) => value && PROXY_KEYS.has(key.toUpperCase()))) {
    return true
  }
  const reached = await Promise.all(urls.map((url) => opensConnection(url, signal)))
  return reached.every(Boolean)
}
