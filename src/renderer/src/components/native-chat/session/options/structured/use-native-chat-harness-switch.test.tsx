// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useNativeChatHarnessSwitch } from './use-native-chat-harness-switch'

import { clearDraftMemoryForTests } from '../../../drafts/native-chat-composer-draft-memory'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from '../../../drafts/native-chat-composer-draft-storage'
import { resetNativeChatComposerDraftPersistenceForTests } from '../../../drafts/native-chat-composer-draft-persistence'

import {
  hydrateNativeChatComposerDrafts,
  resetNativeChatComposerDraftLoadForTests
} from '../../../drafts/native-chat-composer-draft-load'

const { released, remoteCapability, callSession, hostStatusSelector, clientVersion } = vi.hoisted(
  () => ({
    released: vi.fn(() => true),
    remoteCapability: vi.fn<
      (target: unknown, capability: string) => 'supported' | 'unsupported' | 'unknown'
    >(() => 'unknown'),
    callSession: vi.fn<
      (target: unknown, method: string, params?: unknown) => Promise<{ ok: boolean }>
    >(() => Promise.resolve({ ok: true })),
    hostStatusSelector: vi.fn(() => null),
    clientVersion: vi.fn<() => Promise<string>>(() => Promise.resolve('1.4.295'))
  })
)

vi.mock(
  '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({
    isAgentSessionProviderSwitchReleased: released
  })
)

vi.mock('@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability', () => ({
  useStructuredAgentSessionHostCapabilityState: remoteCapability
}))

vi.mock('@/runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: callSession
}))

vi.mock('@/store/slices/runtime-status/views/use-runtime-status-view', () => ({
  useRuntimeHostStatusViewSelector: hostStatusSelector
}))

const args = {
  sessionId: 'session',
  target: { kind: 'local' as const },
  activeAgent: 'claude',
  fence: 1,
  transportEnabled: true
}

let disk: ReturnType<typeof createMemoryNativeChatComposerDraftStorage>

beforeEach(async () => {
  disk = createMemoryNativeChatComposerDraftStorage()
  setNativeChatComposerDraftStorageForTests(disk)
  resetNativeChatComposerDraftLoadForTests()
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: { updater: { getVersion: clientVersion } }
  })
  await hydrateNativeChatComposerDrafts()
})

afterEach(() => {
  cleanup()
  released.mockReturnValue(true)
  remoteCapability.mockReset()
  remoteCapability.mockReturnValue('unknown')
  callSession.mockReset()
  callSession.mockResolvedValue({ ok: true })
  hostStatusSelector.mockClear()
  clientVersion.mockReset()
  clientVersion.mockResolvedValue('1.4.295')
  clearDraftMemoryForTests()
  resetNativeChatComposerDraftPersistenceForTests()
  setNativeChatComposerDraftStorageForTests(null)
})

const remoteArgs = {
  ...args,
  target: { kind: 'environment' as const, environmentId: 'env-old' }
}

it('marks a remote host with unknown capability as host-unreachable with no targetSelection', () => {
  remoteCapability.mockReturnValue('unknown')
  const hook = renderHook(() => useNativeChatHarnessSwitch(remoteArgs))
  expect(hook.result.current?.unavailable).toEqual({
    environmentId: 'env-old',
    reason: 'host-unreachable'
  })
  expect(hostStatusSelector).not.toHaveBeenCalled()
  expect(clientVersion).not.toHaveBeenCalled()
  expect(hook.result.current?.targetSelection).toBeUndefined()
})

it('returns null on a remote host when the release flag is off', () => {
  remoteCapability.mockReturnValue('unsupported')
  released.mockReturnValue(false)
  const gated = renderHook(() => useNativeChatHarnessSwitch(remoteArgs))
  expect(gated.result.current).toBeNull()
})

it('preserves hidePendingSwitchNotice on the unavailable remote-host branch', () => {
  remoteCapability.mockReturnValue('unknown')
  const remoteTarget = { kind: 'environment' as const, environmentId: 'env-offline' }
  const hook = renderHook(
    ({ hide }: { hide: boolean }) =>
      useNativeChatHarnessSwitch({
        ...args,
        target: remoteTarget,
        hidePendingSwitchNotice: hide
      }),
    { initialProps: { hide: true } }
  )
  expect(hook.result.current?.unavailable).toEqual({
    environmentId: 'env-offline',
    reason: 'host-unreachable'
  })
  expect(hook.result.current?.hidePendingSwitchNotice).toBe(true)

  hook.rerender({ hide: false })
  expect(hook.result.current?.unavailable).toEqual({
    environmentId: 'env-offline',
    reason: 'host-unreachable'
  })
  expect(hook.result.current?.hidePendingSwitchNotice).toBeUndefined()
})
