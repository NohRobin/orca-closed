import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { AgentLaunchSettingsOwner } from './agent-launch-settings-transport'
import type { ProspectiveWorkspace } from '@/lib/agent-session/launch/routing/agent-launch-route-input'

type HostRead = {
  promise: Promise<unknown>
  answer: (defaultTuiAgent: TuiAgent) => void
  fail: () => void
}
const hostReads = vi.hoisted(() => new Map<string, HostRead[]>())
const settingsListeners = vi.hoisted(() => new Set<(owner: AgentLaunchSettingsOwner) => void>())

vi.mock('./agent-launch-settings-transport', () => ({
  subscribeHostAgentLaunchSettings: (listener: (owner: AgentLaunchSettingsOwner) => void) => {
    settingsListeners.add(listener)
    return () => settingsListeners.delete(listener)
  },
  readHostAgentLaunchDefaults: (owner: AgentLaunchSettingsOwner) => {
    const { promise, resolve, reject } = Promise.withResolvers<unknown>()
    const reads = hostReads.get(owner.environmentId) ?? []
    reads.push({
      promise,
      answer: (defaultTuiAgent) =>
        resolve({ settings: { defaultTuiAgent, disabledTuiAgents: [] }, structuredKnown: false }),
      fail: () => reject(new Error('host unreachable'))
    })
    hostReads.set(owner.environmentId, reads)
    return promise
  }
}))

const { useAppStore } = await import('@/store/index')
const { ensureAgentLaunchPreferences, readAnsweredAgentLaunchPreferencesForWorkspace } =
  await import('./use-host-agent-launch-preferences')

const hostWorkspace = (environmentId: string): ProspectiveWorkspace => ({
  kind: 'git-worktree',
  runtimeEnvironmentId: environmentId
})
const ensure = (environmentId: string) =>
  ensureAgentLaunchPreferences(useAppStore.getState(), hostWorkspace(environmentId))
const answered = (environmentId: string) =>
  readAnsweredAgentLaunchPreferencesForWorkspace(
    useAppStore.getState(),
    hostWorkspace(environmentId)
  )
const readCount = (environmentId: string): number => hostReads.get(environmentId)?.length ?? 0
const lastRead = (environmentId: string): HostRead | undefined =>
  hostReads.get(environmentId)?.at(-1)

async function failHost(environmentId: string): Promise<void> {
  const read = lastRead(environmentId)
  read?.fail()
  await read?.promise.catch(() => undefined)
}

async function launchPastFirstReadDeadline(environmentId: string): Promise<void> {
  vi.useFakeTimers()
  const launch = ensure(environmentId)
  await vi.advanceTimersByTimeAsync(3_000)
  await expect(launch).resolves.toMatchObject({ defaultTuiAgent: null })
}

describe('host agent launch preferences resource', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not cache a read that fails after the last launch released it', async () => {
    await launchPastFirstReadDeadline('env-down')
    await failHost('env-down')
    expect(answered('env-down')).toBeNull()
    void ensure('env-down')
    expect(readCount('env-down')).toBe(2)
  })
})
