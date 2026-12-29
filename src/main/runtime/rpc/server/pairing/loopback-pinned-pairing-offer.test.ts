// A server pinned to loopback (SSH-managed orcad) must refuse a pairing it cannot serve, never widen its bind (STA-2370).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { OrcaRuntimeRpcServer } from '../runtime-rpc'
import { createOwnerPairingOffer } from './pairing-offer-requests'

it('refuses a pairing without a direct route and keeps listening on loopback', async () => {
  const userDataPath = mkdtempSync(join(tmpdir(), 'orca-loopback-pinned-pairing-'))
  const server = new OrcaRuntimeRpcServer({
    runtime: new OrcaRuntimeService(),
    userDataPath,
    enableWebSocket: true,
    wsPort: 0,
    pinnedBindHost: '127.0.0.1'
  })
  await server.start()
  try {
    const offer = await createOwnerPairingOffer(server, { scope: 'runtime' }, async () => null)
    expect(offer).toMatchObject({ available: false, reason: 'invalid_advertised_endpoint' })
    expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
  } finally {
    await server.stop()
    rmSync(userDataPath, { recursive: true, force: true })
  }
})
