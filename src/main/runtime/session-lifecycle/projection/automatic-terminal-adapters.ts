import {
  offHostLimitRecorder,
  type CooldownStore
} from '../../terminal/recovery/terminal-usage-limit-cooldown'
import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import {
  claudeLaunchAccountId,
  claudeTranscriptConfigDir,
  resolveClaudePaneFolder
} from '../../../../shared/agent-accounts/claude/claude-pane-account-folder'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { normalizeClaudeRuntimeSelection } from '../../../claude-accounts/selection/runtime-selection'
import { detectClaudeTerminalUsageLimit } from '../../terminal/recovery/terminal-usage-limit-detect'
import { warmTerminalPaneAccounts } from '../../terminal/identity/terminal-pane-account-registry'
import * as paneAccounts from '../../terminal/identity/terminal-pane-account-match'
import type {
  AutomaticSwitchTerminalAdapter,
  AutomaticSwitchTerminalPane
} from '../../../providers/accounts/automatic-switch-adapter'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import type { RuntimePtyController } from '../../terminal/lifecycle/runtime-pty-controller-contract'
import { readAgentPaneForeground } from './agent-pane-foreground-read'
import type { ClaudeRateLimitAccountsState } from '../../../../shared/agent-accounts/managed-account-types'

type PaneRecord = { pty: RuntimePtyWorktreeRecord; session: AgentProviderSessionMetadata | null }
type RestartedClaudeEntry = {
  session: AgentProviderSessionMetadata
  accountId: string | null | undefined
}

export type AutomaticTerminalRuntime = {
  readonly ptysById: ReadonlyMap<string, RuntimePtyWorktreeRecord>
  readonly ptyController: () => RuntimePtyController | null
  readonly restartedClaudePanes: Map<string, RestartedClaudeEntry>
  readonly getClaudeSelectionEpoch: () => number
  readonly handleByPtyId: ReadonlyMap<string, string>
  readonly claudeAgentTeams: { holdsHandle(handle: string): boolean }
  readonly accounts: {
    getClaudeAccountsSnapshot(mode?: 'folders'): ClaudeRateLimitAccountsState
  }
  readonly store: () =>
    | CooldownStore<
        Partial<
          Pick<
            GlobalSettings,
            | 'activeClaudeManagedAccountId'
            | 'activeClaudeManagedAccountIdsByRuntime'
            | 'claudeManagedAccounts'
          >
        >
      >
    | undefined
  isReattachedPty(pty: RuntimePtyWorktreeRecord): boolean
  getPtyRecordForPaneKey?(paneKey: string): RuntimePtyWorktreeRecord | undefined
  paneOfPty(pty: RuntimePtyWorktreeRecord | undefined): { paneKey: string | null }
  listClaudePanes(): readonly PaneRecord[]
  claudePaneOf(pty: RuntimePtyWorktreeRecord): PaneRecord | null
  getAgentStatusRowsForPane(paneKey: string): readonly AgentStatusIpcPayload[]
  getAgentStatusRowsForSessionId?(sessionId: string): readonly AgentStatusIpcPayload[]
  readonly persistedPaneAccounts?: paneAccounts.PersistedPaneAccountOps
}

export const liveSnapshotGuards = (
  rt: Pick<AutomaticTerminalRuntime, 'ptysById' | 'getAgentStatusRowsForSessionId'>,
  agent: 'claude',
  excludePty?: (id: string) => boolean
) => ({
  ptyIds: function* (): Iterable<string> {
    for (const [ptyId, pty] of rt.ptysById) {
      if (paneAccounts.isLocalLivePty(pty) && !excludePty?.(ptyId)) {
        yield ptyId
      }
    }
  },
  ...(rt.getAgentStatusRowsForSessionId
    ? {
        sessionRowPaneKeys: (sessionId: string): string[] =>
          rt.getAgentStatusRowsForSessionId!(sessionId)
            .filter((row) => row.agentType === agent && row.providerSession?.id === sessionId)
            .map((row) => row.paneKey)
      }
    : {})
})

export function createClaudeAutomaticTerminalAdapter(
  rt: AutomaticTerminalRuntime,
  accountRevision?: () => number,
  hasRecoveredAfter?: (key: string, since: number) => boolean
): AutomaticSwitchTerminalAdapter {
  let cachedKey: string | null = null
  let cachedSnapshot: ClaudeRateLimitAccountsState | null = null
  let foldersOnly = false
  const getSnapshot = (mode?: 'folders') => {
    const settings = rt.store()?.getSettings()
    const key = `${rt.getClaudeSelectionEpoch()}:${settings ? (normalizeClaudeRuntimeSelection(settings).host ?? '') : ''}`
    if (cachedSnapshot && cachedKey === key && (mode || !foldersOnly)) {
      return cachedSnapshot
    }
    cachedSnapshot = rt.accounts.getClaudeAccountsSnapshot(mode)
    foldersOnly = mode === 'folders'
    cachedKey = key
    return cachedSnapshot
  }
  const isTeam = (ptyId: string) =>
    rt.handleByPtyId.has(ptyId) && rt.claudeAgentTeams.holdsHandle(rt.handleByPtyId.get(ptyId)!)
  const toClaudePane = (pane: PaneRecord, paneKey: string): AutomaticSwitchTerminalPane => ({
    agent: 'claude',
    pty: pane.pty,
    paneKey,
    session: pane.session,
    ...(!pane.session || isTeam(pane.pty.ptyId) ? { cannotFollow: true } : {})
  })
  return {
    agents: ['claude'],
    resumes: true,
    limit: detectClaudeTerminalUsageLimit,
    noteOffHostLimit: offHostLimitRecorder(rt.store, 'claude', hasRecoveredAfter),
    accountRevision,
    hostAccount: () => {
      const host = getSnapshot()
      return claudeLaunchAccountId(host, host.activeAccountId)
    },
    paneForKey: (paneKey) => {
      const pty = rt.getPtyRecordForPaneKey?.(paneKey)
      const pane = paneAccounts.isLocalLivePty(pty) ? rt.claudePaneOf(pty) : null
      return pane ? toClaudePane(pane, paneKey) : null
    },
    ...(rt.persistedPaneAccounts && { warm: warmTerminalPaneAccounts }),
    ...liveSnapshotGuards(rt, 'claude'),
    panes: async () => {
      await (rt.persistedPaneAccounts && warmTerminalPaneAccounts())
      for (const ptyId of rt.restartedClaudePanes.keys()) {
        if (!rt.ptysById.get(ptyId)?.connected) {
          rt.restartedClaudePanes.delete(ptyId)
        }
      }
      return rt.listClaudePanes().flatMap((pane) => {
        const paneKey = rt.paneOfPty(pane.pty).paneKey
        return paneKey ? [toClaudePane(pane, paneKey)] : []
      })
    },
    paneAccount: (pane) => {
      const persisted = rt.persistedPaneAccounts?.match('claude', pane)
      if (persisted?.matched || persisted?.hasRecord) {
        return persisted.matched ? persisted.accountId : undefined
      }
      const restarted = rt.restartedClaudePanes.get(pane.pty.ptyId)
      if (restarted) {
        return restarted.accountId
      }
      if (
        !claudeTranscriptConfigDir(pane.session?.transcriptPath) ||
        rt
          .getAgentStatusRowsForPane(pane.paneKey)
          .some((c) => c.agentType === 'claude' && c.providerSessionOnly)
      ) {
        return undefined
      }
      const f = resolveClaudePaneFolder(
        pane.session?.transcriptPath,
        rt.store()?.getSettings().claudeManagedAccounts ?? [],
        getSnapshot('folders'),
        process.platform
      )
      return f?.kind === 'account' ? f.accountId : f?.kind === 'system-default' ? null : undefined
    },
    paneStillMoves: async (pane) => {
      const pty = rt.ptysById.get(pane.pty.ptyId)
      const cur = pty?.connected ? rt.claudePaneOf(pty) : null
      return (
        Boolean(
          cur && pane.session && cur.session?.id === pane.session.id && !isTeam(pane.pty.ptyId)
        ) && (await readAgentPaneForeground(rt.ptyController(), pane.pty.ptyId, 'claude')) === true
      )
    },
    noteRestarted: (ptyId, accountId, context) => {
      if (context?.previousPtyId) {
        rt.restartedClaudePanes.delete(context.previousPtyId)
        rt.persistedPaneAccounts?.forget(context.previousPtyId)
      }
      if (context?.session) {
        rt.restartedClaudePanes.set(ptyId, { session: context.session, accountId })
        rt.persistedPaneAccounts?.note('claude', ptyId, accountId, context.session.id)
      }
    }
  }
}
