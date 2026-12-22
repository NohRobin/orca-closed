// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'

import { afterEach, expect, it, vi } from 'vitest'

import { useAppStore } from '@/store/index'
import { clearRuntimeCompatibilityCache } from '@/runtime/rpc/compatibility/runtime-compatibility-cache'

import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'

import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import {
  MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
  RUNTIME_PROTOCOL_VERSION
} from '../../../../shared/remote-runtime/protocol/protocol-version'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { CLAUDE_RESET_GRANT_RUNTIME_CAPABILITY } from '../../../../shared/remote-runtime/protocol/account-runtime-capabilities'

import { useAccountOwnerUsage } from './usage/use-owner-usage-rate-limits'

const pausedAccounts = { claude: ['backup'] }

const status: RuntimeStatus = {
  runtimeId: 'fixture',
  rendererGraphEpoch: 0,
  graphStatus: 'ready',
  authoritativeWindowId: null,
  liveTabCount: 0,
  liveLeafCount: 0,
  hostPlatform: 'linux',
  runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION,
  minCompatibleRuntimeClientVersion: MIN_COMPATIBLE_RUNTIME_CLIENT_VERSION,
  capabilities: [CLAUDE_RESET_GRANT_RUNTIME_CAPABILITY]
}

function response(result: unknown) {
  return { ok: true as const, id: 'fixture', _meta: { runtimeId: status.runtimeId }, result }
}

function bridge() {
  const calls: string[] = []
  const subscriptions: string[] = []
  const releases: string[] = []
  const ownerStreams: Parameters<Window['api']['runtimeEnvironments']['subscribe']>[1][] = []
  const loginStreams: typeof ownerStreams = []
  const direct = vi.fn(async () => ({ accounts: [], activeAccountId: null }))
  const call = async ({ method }: { method: string }) => {
    calls.push(method)
    switch (method) {
      case 'status.get':
        return response(status)
      case 'host.wsl.listDistros':
        return response([])
      case 'host.wsl.isAvailable':
      case 'host.pwsh.isAvailable':
      case 'host.gitBash.isAvailable':
        return response(false)
      default:
        return response({})
    }
  }
  const subscribe: Window['api']['runtimeEnvironments']['subscribe'] = async (
    { method },
    handlers
  ) => {
    subscriptions.push(method)
    if (method === 'accounts.subscribe') {
      ownerStreams.push(handlers)
    }
    return { unsubscribe: () => releases.push(method), sendBinary: () => true }
  }
  Object.assign(window, {
    api: {
      runtimeEnvironments: { call, subscribe },
      claudeAccounts: { list: direct },
      rateLimits: {
        refreshOnOwnerReturn: direct,
        readUsageForRuntimeTarget: async () => null
      }
    }
  })
  return { calls, subscriptions, releases, ownerStreams, loginStreams, direct }
}

afterEach(() => {
  cleanup()
  clearRuntimeCompatibilityCache()
  vi.useRealTimers()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('reads local pause IDs only for the enabled desktop owner', async () => {
  const transport = bridge()
  const settings = getDefaultSettings('/fixture')
  const readIds = vi.fn(() => pausedAccounts)
  const local = createEmptyRateLimitState()
  useAppStore.setState({
    settings: {
      ...settings,
      automaticAccountSwitching: false,
      get pausedAccounts() {
        return readIds()
      }
    }
  })
  const initialProps: { distro: string | null } = { distro: null }
  const { result, rerender } = renderHook(
    ({ distro }) =>
      useAccountOwnerUsage({ target: { kind: 'local' }, wslHostDistro: distro }, local),
    { initialProps }
  )
  expect(result.current.pausedAccounts).toBeUndefined()
  expect(readIds).not.toHaveBeenCalled()
  act(() =>
    useAppStore.setState({
      settings: {
        ...settings,
        automaticAccountSwitching: true,
        pausedAccounts
      }
    })
  )
  const lookup = result.current.pausedAccounts
  expect(lookup?.claude).toEqual(new Set(['backup']))
  act(() =>
    useAppStore.setState({
      settings: {
        ...settings,
        machineName: 'Fixture',
        automaticAccountSwitching: true,
        pausedAccounts
      }
    })
  )
  expect(result.current.pausedAccounts).toBe(lookup)
  await act(async () => rerender({ distro: 'Ubuntu' }))
  expect(result.current.pausedAccounts).toBeUndefined()
  expect(transport.subscriptions).toEqual([])
})
