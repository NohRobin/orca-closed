import { hostSelectionId } from '../../../providers/accounts/host-account-mutation-queue'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { switchTargetHold } from './switch-target-hold'
import type { OrderedAccountProvider } from '../../../../shared/agent-accounts/provider-account-order'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { withTimeoutResult } from '../../../../shared/concurrency/promise-timeout-fallback'
import { roomReadingAt } from '../../../../shared/settings/account-fallback-cooldowns'
import {
  automaticAccountSwitchAfter,
  type AutomaticAccountSwitchProvider
} from '../../../../shared/settings/host-owned-settings'
import type {
  AccountSwitchSettings,
  AccountSwitchStatePatch
} from '../../../providers/accounts/automatic-account-switch'
import type {
  AutomaticSwitchAdapter,
  AutomaticSwitchProvider
} from '../../../providers/accounts/automatic-switch-adapter'
import { onwardAdapterMethods } from '../../../providers/accounts/automatic-switch-onward'
import { createOtherSavedAccountCheck } from '../../../providers/accounts/other-saved-account'
import type { RateLimitService } from '../../../rate-limits/service/rate-limit-service'
import type { RuntimeAccountController } from '../environment/runtime-account-controller'
import type { RecoveryContextCache } from '../lifecycle/structured-session-recovery-options'
import { agentHookServer } from '../../../agent-hooks/server/agent-hook-server'
import { createPersistedPaneAccountOps } from '../../terminal/identity/terminal-pane-account-match'
import {
  createClaudeAutomaticTerminalAdapter,
  type AutomaticTerminalRuntime
} from '../../session-lifecycle/projection/automatic-terminal-adapters'
import { createManagedDataSwitchAdapter } from '../../../managed-data-accounts/automatic-managed-data-account-switch'
import { getManagedDataAccountService } from '../../../managed-data-accounts/service'
import { onProfileSignIn } from '../../../managed-data-accounts/profile-sign-in-marks'
import type { ManagedDataAccountProvider } from '../../../../shared/agent-accounts/managed-account-types'

export type HostAutomaticSwitchAdapterDeps = {
  settings: () => AccountSwitchSettings
  stateKey: (provider: AutomaticAccountSwitchProvider, now: number, extra?: string) => string
  hostAccountSelection: (
    provider: OrderedAccountProvider
  ) => ReturnType<RuntimeAccountController['hostAccountSelection']>
  usageRateLimits: () => RateLimitService | null
  hasRecoveredAfter?: (provider: OrderedAccountProvider, key: string, since: number) => boolean
  structuredAgentLaunchEnv: (
    provider: OrderedAccountProvider,
    settings: AccountSwitchSettings
  ) => NodeJS.ProcessEnv
  launchHome: (record: AgentSessionRecord) => Promise<AgentSessionAccountHome | null>
  hostLaunchHome: (provider: OrderedAccountProvider) => Promise<AgentSessionAccountHome | null>
  resolveWorkspacePath: (workspaceId: string) => Promise<string>
  requireStore: () => {
    getSettings: () => AccountSwitchSettings
    onSettingsChanged?: RuntimeStore['onSettingsChanged']
    updateSettings?: (patch: AccountSwitchStatePatch) => void
    flushPendingOrThrowAsync?: (opts: {
      drainToStableGeneration: boolean
      trackedOnly: boolean
    }) => Promise<void>
  }
  terminalRuntime: AutomaticTerminalRuntime
}

export function createHostAutomaticSwitchAdapters(
  deps: HostAutomaticSwitchAdapterDeps
): ReadonlyMap<AutomaticSwitchProvider, AutomaticSwitchAdapter> {
  const transcripts = new WeakMap<AgentSessionRecord, RecoveryContextCache>()
  const terminalRuntime = deps.terminalRuntime.persistedPaneAccounts
    ? deps.terminalRuntime
    : {
        ...deps.terminalRuntime,
        persistedPaneAccounts: createPersistedPaneAccountOps(
          deps.terminalRuntime.ptysById,
          (pty) => deps.terminalRuntime.paneOfPty(pty),
          agentHookServer
        )
      }
  let host = hostSelectionId('claude', deps.settings())
  let revision = 0
  deps.requireStore().onSettingsChanged?.((_updates, settings) => {
    const selected = hostSelectionId('claude', settings)
    if (selected !== host) {
      host = selected
      revision += 1
    }
  })
  const rec = (p: OrderedAccountProvider) =>
    deps.hasRecoveredAfter
      ? (k: string, s: number) => deps.hasRecoveredAfter!(p, k, s)
      : (k: string, s: number) =>
          roomReadingAt(deps.usageRateLimits()?.cachedAccountUsage(p, true), p, k, s) !== undefined
  const claudeTerminal = createClaudeAutomaticTerminalAdapter(
    terminalRuntime,
    () => revision,
    rec('claude')
  )

  const managedAdapter = (
    provider: OrderedAccountProvider,
    label: string
  ): AutomaticSwitchAdapter => {
    const otherSavedAccount = createOtherSavedAccountCheck(provider)
    let inFlightSwitch: Promise<void> | null = null
    return {
      provider,
      targetHold: switchTargetHold(
        provider,
        deps.settings,
        deps.usageRateLimits,
        claudeTerminal.hostAccount
      ),
      label,
      after: () => automaticAccountSwitchAfter(deps.settings(), provider),
      idle: () => deps.hostAccountSelection(provider)?.accountMutationIdle() ?? true,
      stateKey: (now) => deps.stateKey(provider, now),
      hasOtherAccount: () => otherSavedAccount(deps.settings()),
      ...onwardAdapterMethods(provider, deps.settings),
      terminal: claudeTerminal,
      switch: async (input) => {
        if (inFlightSwitch) {
          await withTimeoutResult(inFlightSwitch, 15_000)
          return
        }
        const selection = deps.hostAccountSelection(provider)
        if (!selection?.accountMutationIdle()) {
          return
        }
        let releaseFlight!: () => void
        const flight = new Promise<void>((resolve) => {
          releaseFlight = resolve
        })
        inFlightSwitch = flight
        try {
          const store = deps.requireStore()
          const [
            { MANAGED_ACCOUNT_LANES, switchAccountAfterLimit },
            { structuredSessionRecoveryOptions }
          ] = await Promise.all([
            import('../../../providers/accounts/automatic-account-switch'),
            import('../lifecycle/structured-session-recovery-options')
          ])
          return await switchAccountAfterLimit(
            { ...input, provider },
            {
              lane: MANAGED_ACCOUNT_LANES[provider],
              settings: deps.settings,
              saveState: (patch) => {
                store.updateSettings?.(patch)
              },
              rateLimits: deps.usageRateLimits(),
              hasRecoveredAfter: deps.hasRecoveredAfter
                ? (k: string, s: number) => deps.hasRecoveredAfter!(provider, k, s)
                : undefined,
              markSignedOut: (id, signedOutAt) => selection.markAccountSignedOut(id, signedOutAt),
              now: Date.now,
              launchEnv: () => ({
                ...process.env,
                ...deps.structuredAgentLaunchEnv(provider, deps.settings())
              }),
              launchHome: deps.launchHome,
              hostLaunchHome: () => deps.hostLaunchHome(provider),
              transcript: async (record, env, assertCurrent) => {
                const cache = transcripts.get(record) ?? {}
                transcripts.set(record, cache)
                const recovery = await structuredSessionRecoveryOptions(record, env, {
                  cache,
                  resolveWorkspacePath: deps.resolveWorkspacePath,
                  assertCurrent
                })
                return recovery.transcriptPath
              },
              canPrepare: selection.accountMutationIdle,
              select: (id, beforeCommit) => selection.selectHostAccountIfIdle(id, beforeCommit)
            }
          )
        } finally {
          if (inFlightSwitch === flight) {
            inFlightSwitch = null
          }
          releaseFlight()
        }
      }
    }
  }

  const dataAdapter = (provider: ManagedDataAccountProvider, label: string) =>
    createManagedDataSwitchAdapter(provider, label, {
      settings: deps.settings,
      saveState: (patch) => deps.requireStore().updateSettings?.(patch),
      service: getManagedDataAccountService,
      stateKey: (now, extra) => deps.stateKey(provider, now, extra),
      now: Date.now
    })

  // OpenCode and OpenCode 2 share one profile pool, so one adapter decides both.
  const openCode = dataAdapter('opencode', 'OpenCode')
  onProfileSignIn((_provider, id, signedIn) => {
    if (signedIn) {
      openCode.signedIn(id)
    } else {
      void openCode.hopAfterSignOut(id).catch(() => {})
    }
  })
  return new Map<AutomaticSwitchProvider, AutomaticSwitchAdapter>([
    ['claude', managedAdapter('claude', 'Claude')],
    ['opencode', openCode],
    ['opencode2', openCode]
  ])
}
