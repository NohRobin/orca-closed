import { beforeEach, describe, expect, it, vi } from 'vitest'
import { selectClaudeProviderAccount } from './runtime-provider-account-selection'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: mocks.rpc }))

const remote = { kind: 'environment' as const, environmentId: 'paired' }

describe('remote provider account selection', () => {
  beforeEach(() => {
    mocks.rpc.mockReset()
    mocks.rpc.mockResolvedValue({ accounts: [], activeAccountId: null })
  })

  it('refuses a remote Claude WSL system-default select instead of clearing the host slot', async () => {
    await expect(
      selectClaudeProviderAccount(remote, { accountId: null, runtime: 'wsl', wslDistro: 'Ubuntu' })
    ).rejects.toThrow(/WSL lane/)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})
