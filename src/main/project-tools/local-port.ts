import { lookup } from 'node:dns/promises'
import { createConnection, createServer } from 'node:net'

const reserved = new Set<number>()

async function canListen(port: number, host: string) {
  return new Promise<boolean>((resolve, reject) => {
    const server = createServer()
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
        resolve(false)
      } else {
        reject(error)
      }
    })
    server.listen(port, host, () => server.close(() => resolve(true)))
  })
}

/** Opens a TCP connection and sends nothing. */
export async function isListening(port: number, host: string) {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ port, host })
    const settle = (value: boolean) => {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(300, () => settle(false))
    socket.once('connect', () => settle(true))
    socket.once('error', () => settle(false))
  })
}

async function loopbackAddresses(host: string) {
  if (host !== 'localhost') {
    return [host]
  }
  const addresses = (await lookup(host, { all: true })).map(({ address }) => address)
  if (addresses.some((address) => address !== '127.0.0.1' && address !== '::1')) {
    throw new Error('localhost가 로컬 주소가 아닙니다.')
  }
  return addresses
}

async function isFree(port: number, addresses: string[]) {
  let usable = false
  for (const address of addresses) {
    const free = await canListen(port, address).catch((error: NodeJS.ErrnoException) => {
      // localhost may still resolve to ::1 where IPv6 is disabled.
      if (error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT') {
        return undefined
      }
      throw error
    })
    // A wildcard listener can coexist with our loopback bind, so also check that nothing answers.
    if (free === false || (free && (await isListening(port, address)))) {
      return false
    }
    usable ||= free === true
  }
  if (!usable) {
    throw new Error('로컬 주소를 사용할 수 없습니다.')
  }
  return true
}

/** Holds a free loopback port until releasePort, so parallel workspaces never race for one. */
export async function reservePort(start: number, host: string) {
  const addresses = await loopbackAddresses(host)
  for (let port = start; port <= 65535 && port < start + 100; port++) {
    if (reserved.has(port)) {
      continue
    }
    reserved.add(port)
    const free = await isFree(port, addresses).catch((error) => {
      reserved.delete(port)
      throw error
    })
    if (free) {
      return port
    }
    reserved.delete(port)
  }
  throw new Error('사용 가능한 포트가 없습니다.')
}

export function releasePort(port: number) {
  reserved.delete(port)
}
