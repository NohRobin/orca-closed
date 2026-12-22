import { expect, it, vi } from 'vitest'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { HOST_SYSTEM_DEFAULT_USAGE_IDS } from '../../../../shared/agent-accounts/host-system-default-usage'
import type { ClaudeManagedAccount } from '../../../../shared/agent-accounts/managed-account-types'
import { indexAccountUsageObservations } from '../../../../shared/agent-usage/rate-limits/account-usage-observations'
import { createGlobalSettingsFixture } from '../../../../shared/settings/global-settings-test-fixture'
import type { AutomaticSwitchAdapter } from '../../../providers/accounts/automatic-switch-adapter'
import { switchTargetHold } from '../../agent-session/installation/switch-target-hold'
import { bindTerminalLimitAvailability } from './terminal-limit-availability'
import {
  limitProjector,
  managedBackup,
  type LimitScope,
  type LimitUsage
} from './terminal-limit-eligibility'

const T = 1_800_001
function reading(session: number | null, weekly?: number): ProviderRateLimits {
  return {
    provider: 'claude',
    status: 'ok',
    error: null,
    updatedAt: 0,
    session: { usedPercent: 100, resetsAt: session, windowMinutes: 300, resetDescription: null },
    weekly:
      weekly === undefined
        ? null
        : { usedPercent: 100, resetsAt: weekly, windowMinutes: 10080, resetDescription: null }
  }
}

it.each([
  [T - 1, 0, null, undefined, 0, 'blocked', T],
  [T, 0, null, undefined, 0, 'unknown', Infinity],
  [T - 1, 0, null, T + 100, 0, 'blocked', T + 100],
  [T, 0, null, T + 100, 0, 'blocked', T + 100],
  [T, 1, null, T + 100, 0, 'unknown', Infinity],
  [T - 1, 1, T + 100, undefined, 0, 'blocked', T],
  [T - 1, 0, T + 100, undefined, T + 200, 'blocked', T + 200],
  [T - 1, 0, T + 200, undefined, T + 100, 'blocked', T + 200],
  [T + 200, 0, T + 200, undefined, T + 100, 'unknown', Infinity]
] as const)(
  'projects backup at %i with authentication %i and reset %s',
  (now, auth, session, weekly, cooldown, state, end) => {
    expect(
      managedBackup(
        reading(session, weekly),
        { lastAuthenticatedAt: auth },
        undefined,
        cooldown,
        now
      )
    ).toEqual([state, end])
  }
)

function lanes() {
  let observed = indexAccountUsageObservations<ProviderRateLimits>(null, [])
  const settings = createGlobalSettingsFixture({ activeClaudeManagedAccountId: 'a' })
  const service: LimitUsage = {
    cachedAccountUsage: () => observed,
    cachedUsageRevision: () => 0,
    onStateChange: () => () => {},
    onUsageChange: () => () => {}
  }
  const adapter = (): AutomaticSwitchAdapter => ({
    provider: 'claude',
    label: 'claude',
    after: () => settings.automaticAccountSwitchFloors?.claude ?? 0,
    idle: () => true,
    stateKey: () => '',
    switch: async () => undefined,
    targetHold: switchTargetHold(
      'claude',
      () => settings,
      () => service
    )
  })
  return {
    settings,
    projection: (scope: LimitScope, now = 1) =>
      limitProjector(settings, service, now)(scope, adapter()),
    system: (value: ProviderRateLimits) => {
      observed = indexAccountUsageObservations(
        {
          ...value,
          usageMetadata: {
            ...value.usageMetadata,
            readingAccount: { accountId: null, runtime: 'host', wslDistro: null }
          }
        },
        []
      )
    }
  }
}

it('separates default-account holds, covered backup usage and deadlines from the selected Claude account', () => {
  const h = lanes()
  const backup: ClaudeManagedAccount = {
    id: 'b',
    email: 'b@test.invalid',
    managedAuthPath: '/tmp/b',
    authMethod: 'subscription-oauth',
    createdAt: 0,
    updatedAt: 0,
    lastAuthenticatedAt: 0
  }
  h.settings.claudeManagedAccounts = [backup]
  h.system(reading(100))
  const first = h.projection('claude')
  expect(first.next).toBe(100)
  h.system(reading(200))
  expect(h.projection('claude')).toEqual({ tuple: first.tuple, next: 200 })
  h.system(reading(null))
  expect(h.projection('claude')).toEqual({ tuple: first.tuple, next: T })
  h.settings.accountCooldowns = { claude: { [HOST_SYSTEM_DEFAULT_USAGE_IDS.claude]: T + 50 } }
  expect(h.projection('claude').next).toBe(T + 50)
  h.settings.accountCooldowns = {}
  const open = { ...reading(null), session: { ...reading(null).session!, usedPercent: 50 } }
  h.system({ ...open, fableWeekly: reading(300).session })
  const fable = h.projection('fable')
  const ordinary = h.projection('claude')
  expect(ordinary.next).toBe(T)
  expect(fable.next).toBe(300)
  h.system(open)
  expect(h.projection('claude')).toEqual(ordinary)
  expect(h.projection('fable').tuple).not.toEqual(fable.tuple)
  h.system({
    ...reading(200),
    extraUsage: {
      unit: 'credits',
      balance: 7,
      unlimited: false,
      enabled: true,
      disabledReason: null,
      resetsAt: null
    }
  })
  expect(h.projection('claude').tuple).not.toEqual(first.tuple)
  h.system({ ...open, status: 'error', usageMetadata: { signedOutAt: 1 } })
  const signedOut = h.projection('claude')
  expect(signedOut.tuple).toContain('signed-out')
  backup.lastAuthenticatedAt = 2
  expect(h.projection('claude').tuple).not.toContain('signed-out')
  h.settings.claudeManagedAccounts.push({ ...backup, id: 'guest', managedAuthRuntime: 'wsl' })
  expect(h.projection('claude').tuple).not.toContain('guest')
  h.settings.automaticAccountSwitchFloors = { claude: 15 }
  expect(h.projection('claude').tuple[0]).toBe(15)
})

it('routes only relevant settings and disposes listeners', () => {
  const state = createGlobalSettingsFixture()
  const getSettings = vi.fn(() => state)
  type Listen = NonNullable<
    Parameters<typeof bindTerminalLimitAvailability>[0]['onSettingsChanged']
  >
  let update: Parameters<Listen>[0] | undefined
  let dispose: (() => void) | undefined
  const refresh = vi.fn()
  const clearHolderSnapshots = vi.fn()
  const noteClaude = vi.fn()
  bindTerminalLimitAvailability(
    {
      getSettings,
      onSettingsChanged: (listener) => {
        update = listener
        return () => {
          update = undefined
        }
      }
    },
    {
      notePtyExited: () => {},
      bindAvailability: (_get, cleanup) => {
        dispose = cleanup
      },
      refreshAvailability: refresh
    },
    { clearHolderSnapshots },
    noteClaude
  )
  update?.({ appFontFamily: 'Geist' }, state)
  expect(refresh).not.toHaveBeenCalled()
  update?.({ activeClaudeManagedAccountId: 'b' }, state)
  expect(refresh).toHaveBeenLastCalledWith(new Set(['claude']))
  expect(noteClaude).toHaveBeenCalledOnce()
  update?.({ automaticAccountSwitching: false }, state)
  expect(clearHolderSnapshots).toHaveBeenCalledOnce()
  expect(refresh).toHaveBeenLastCalledWith()
  expect(getSettings).not.toHaveBeenCalled()
  dispose?.()
  expect(update).toBeUndefined()
})
