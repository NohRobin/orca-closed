// A profile an older version paired phones in: they can no longer sign in, and paired computers still do.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { OrcaRuntimeRpcServer } from '../runtime-rpc'

it('drops saved phones at start and keeps paired computers', async () => {
  const userDataPath = mkdtempSync(join(tmpdir(), 'orca-retired-phones-'))
  const row = { name: 'Device', pairedAt: 1, lastSeenAt: 2 }
  writeFileSync(
    join(userDataPath, 'orca-devices.json'),
    JSON.stringify([
      { ...row, deviceId: 'phone', token: 'phone-token', scope: 'mobile' },
      { ...row, deviceId: 'phone-before-scopes', token: 'old-phone-token' },
      { ...row, deviceId: 'laptop', token: 'laptop-token', scope: 'runtime' }
    ])
  )
  const server = new OrcaRuntimeRpcServer({
    runtime: new OrcaRuntimeService(),
    userDataPath,
    enableWebSocket: true,
    wsPort: 0,
    pinnedBindHost: '127.0.0.1'
  })
  await server.start()
  try {
    const registry = server.getDeviceRegistry()!
    expect(registry.validateToken('phone-token')).toBeNull()
    expect(registry.validateToken('old-phone-token')).toBeNull()
    expect(registry.validateToken('laptop-token')?.deviceId).toBe('laptop')
    expect(
      JSON.parse(readFileSync(join(userDataPath, 'orca-devices.json'), 'utf8')).map(
        (device: { deviceId: string }) => device.deviceId
      )
    ).toEqual(['laptop'])
    // Not corruption: nothing is set aside.
    expect(readdirSync(userDataPath).filter((name) => name.includes('corrupt'))).toEqual([])
  } finally {
    await server.stop()
    rmSync(userDataPath, { recursive: true, force: true })
  }
})
