import type { ClaudeAccountSwitchRunningSessions } from '../../../../shared/agent-accounts/claude/claude-account-switch-settings'
import { hasAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import { getManagedDataAccountService } from '../../../managed-data-accounts/service'
import type {
  ClaudeAccountSelectedHandler,
  ClaudeAccountSelectResult,
  ClaudeAccountSignIn,
  ClaudeRateLimitAccountsState,
  ClaudeSignInRequest,
  ManagedDataAccountProvider,
  ManagedDataAccountsState
} from '../../../../shared/agent-accounts/managed-account-types'
import type { RateLimitService } from '../../../rate-limits/service/rate-limit-service'
import type {
  HostAccountSignInChannel,
  HostAccountSignInProvider,
  HostAccountSignInStatus
} from '../../../../shared/agent-accounts/host-account-sign-in-types'
import type { RuntimeTargetUsageProvider } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { CommitMessageAgentEnvironmentResolvers } from '../../../text-generation/execution/commit-message-agent-environment'
import {
  getClaudeSelectionTargetForAccount,
  getSelectedClaudeAccountIdInState,
  type ClaudeAccountSelectionTarget
} from '../../../claude-accounts/selection/runtime-selection'
import {
  ACCOUNTS_MANAGED_BY_DESKTOP_ERROR_CODE,
  hostAccountsManagedByDesktopMessage,
  type HostAccountLaunchEnv
} from '../../../../shared/agent-launch/startup/host-account-launch-env'
import type { HostClaudeProfileRefresh } from './host-claude-profile-refresh'
import { HostAccountLaunchEnvState } from './host-account-launch-env-state'
import { subscribeRuntimeAccountChanges } from './runtime-account-change-subscription'
import type { AccountUsageUpdate } from '../../../../shared/agent-usage/rate-limits/rate-limit-usage-updates'
import {
  readRuntimeAccountsSnapshot,
  readStreamDataAccountsSnapshot,
  type RuntimeAccountsStreamSnapshot
} from './runtime-account-snapshot'
import type { ManagedAccountNameProvider } from '../../../../shared/agent-accounts/managed-account-display-names'
import type { AccountsSnapshot, RuntimeAccountServices } from './runtime-account-services'

export class RuntimeAccountController {
  private services: RuntimeAccountServices | null = null
  readonly onRateLimits = new Set<(service: RateLimitService) => void>()
  private commitMessageAgentEnvironment: CommitMessageAgentEnvironmentResolvers | null = null
  private readonly hostAccounts = new HostAccountLaunchEnvState(() => this.services !== null)

  constructor(
    private readonly onClaudeAccountSelected: ClaudeAccountSelectedHandler = async () => undefined
  ) {}

  setServices(services: RuntimeAccountServices): void {
    this.services = services
    this.onRateLimits.forEach((listener) => listener(services.rateLimits))
  }

  setCommitMessageAgentEnvironment(resolvers: CommitMessageAgentEnvironmentResolvers): void {
    this.commitMessageAgentEnvironment = resolvers
  }

  getCommitMessageAgentEnvironment(): CommitMessageAgentEnvironmentResolvers | undefined {
    return this.commitMessageAgentEnvironment ?? this.hostAccounts.commitMessageAgentEnvironment()
  }

  /** Refused where this host has account services of its own: they already decide every launch. */
  setHostLaunchEnv(launchEnv: HostAccountLaunchEnv): void {
    this.hostAccounts.setHostLaunchEnv(launchEnv)
  }

  /** orcad's store: starts from the last pushed env, so launches before a reconnect keep it. */
  restoreHostLaunchEnv(
    saved: HostAccountLaunchEnv | null,
    persist: (launchEnv: HostAccountLaunchEnv) => void,
    options: { expectDesktopPush?: boolean; refreshClaudeProfile?: HostClaudeProfileRefresh } = {}
  ): void {
    this.hostAccounts.restoreHostLaunchEnv(saved, persist, options)
  }

  /** Before a launch for `agent` this host starts: the first account push, then a Claude refresh. */
  prepareHostAgentLaunch(agent: string | null | undefined): Promise<void> {
    return this.hostAccounts.prepareHostAgentLaunch(agent)
  }

  /** The desktop-selected account env for a process `agent` starts here; empty when none. */
  hostLaunchEnvFor(agent: string | null | undefined): Readonly<Record<string, string>> {
    return this.hostAccounts.hostLaunchEnvFor(agent)
  }

  /** Null where the desktop that owns this host's accounts polls usage instead (a WSL host). */
  usageRateLimits(): RateLimitService | null {
    return this.services?.rateLimits ?? null
  }

  /** Refuses where no poller would read a saved key, so a save is never reported for nothing. */
  requireUsageRateLimits(): RateLimitService {
    return this.requireServices().rateLimits
  }

  getClaudeConfigDirectory(target: ClaudeAccountSelectionTarget): string | null {
    return this.services?.claudeAccounts.getRuntimeConfigDir(target) ?? null
  }

  getClaudeAccountsSnapshot(mode?: 'folders'): ClaudeRateLimitAccountsState {
    return this.requireServices().claudeAccounts.listAccounts(mode)
  }

  /** Undefined on a host whose desktop manages its Claude accounts. */
  async readClaudeAccountsAsync() {
    return this.services?.claudeAccounts.listAccountsAsync()
  }

  async getSnapshot(): Promise<AccountsSnapshot> {
    const { snapshot } = await readRuntimeAccountsSnapshot(this.requireServices(), () =>
      this.dataAccountsSnapshot()
    )
    return snapshot
  }

  async getStreamSnapshot(): Promise<RuntimeAccountsStreamSnapshot> {
    return readRuntimeAccountsSnapshot(this.requireServices(), readStreamDataAccountsSnapshot)
  }

  dataAccountsSnapshot(): Pick<AccountsSnapshot, 'opencode'> {
    if (!hasAppEnvironment()) {
      return {}
    }
    const service = getManagedDataAccountService()
    return { opencode: service.list('opencode') }
  }

  addDataFromHome(
    provider: ManagedDataAccountProvider,
    sourceDataHome: string,
    label: string
  ): Promise<ManagedDataAccountsState> {
    return getManagedDataAccountService().add(provider, sourceDataHome, label)
  }

  selectData(
    provider: ManagedDataAccountProvider,
    accountId: string | null
  ): Promise<ManagedDataAccountsState> {
    return getManagedDataAccountService().select(provider, accountId)
  }

  removeData(
    provider: ManagedDataAccountProvider,
    accountId: string
  ): Promise<ManagedDataAccountsState> {
    return getManagedDataAccountService().remove(provider, accountId)
  }

  async refreshForMobile(displayedAccounts?: readonly RuntimeTargetUsageProvider[]): Promise<void> {
    const { rateLimits } = this.requireServices()
    await Promise.allSettled([
      rateLimits.refresh(displayedAccounts),
      // Keep the RPC within the mobile 30s timeout while the forced pass finishes and streams results.
      withTimeout(rateLimits.fetchInactiveClaudeAccountsOnOpen(false, true), 10_000, undefined)
    ])
  }

  async refreshForMobileSubscriber(): Promise<void> {
    const { rateLimits } = this.requireServices()
    await Promise.allSettled([
      rateLimits.refreshIfStale(),
      rateLimits.fetchInactiveClaudeAccountsOnOpen()
    ])
  }

  /** Desktop switches go through IPC and handle their own sessions; this path moves the others. */
  async selectClaude(
    accountId: string | null,
    options: {
      movesRunningSessions?: true
      runningSessions?: ClaudeAccountSwitchRunningSessions
      answersAsk?: true
      answersAskId?: string
    } = {}
  ): Promise<ClaudeAccountSelectResult> {
    const { claudeAccounts } = this.requireServices()
    if (options.movesRunningSessions) {
      return claudeAccounts.selectAccount(accountId)
    }
    const before = claudeAccounts.listAccounts()
    // An answer to Ask selects nothing, so it can never undo a later switch.
    const after = options.answersAsk
      ? await claudeAccounts.withSystemDefaultSignInStatus(before)
      : await claudeAccounts.selectAccount(accountId)
    const account = before.accounts.find((candidate) => candidate.id === accountId)
    const target: ClaudeAccountSelectionTarget = account
      ? getClaudeSelectionTargetForAccount(account)
      : { runtime: 'host' }
    const runningSessions = await this.onClaudeAccountSelected({
      target,
      before: { state: before, accountId: getSelectedClaudeAccountIdInState(before, target) },
      after: { state: after, accountId: getSelectedClaudeAccountIdInState(after, target) },
      ...(options.runningSessions ? { runningSessions: options.runningSessions } : {}),
      ...(options.answersAsk ? { answersAskFor: accountId } : {}),
      ...(options.answersAsk && options.answersAskId ? { answersAskId: options.answersAskId } : {})
    })
    return runningSessions ? { ...after, runningSessions } : after
  }

  hostAccountSelection(provider: 'claude') {
    return provider === 'claude' ? this.services?.claudeAccounts : undefined
  }

  removeClaude(accountId: string): Promise<ClaudeRateLimitAccountsState> {
    return this.requireServices().claudeAccounts.removeAccount(accountId)
  }

  beginClaudeSignIn(request: ClaudeSignInRequest): Promise<ClaudeAccountSignIn> {
    return this.requireServices().claudeAccounts.beginSignIn(request)
  }

  finishClaudeSignIn(
    signIn: Omit<ClaudeAccountSignIn, 'configDir'>
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.requireServices().claudeAccounts.finishSignIn(signIn)
  }

  cancelClaudeSignIn(signIn: Omit<ClaudeAccountSignIn, 'configDir'>): Promise<void> {
    return this.requireServices().claudeAccounts.cancelSignIn(signIn)
  }

  /** Adds, or re-authenticates `accountId`, a host account whose login a client on another device finishes. */
  async runHostSignIn(
    _provider: HostAccountSignInProvider,
    channel: HostAccountSignInChannel,
    accountId?: string
  ): Promise<Pick<HostAccountSignInStatus, 'claude'>> {
    const { claudeAccounts } = this.requireServices()
    return { claude: await claudeAccounts.signInWithPastedCode(channel, accountId) }
  }

  renameAccount(_provider: ManagedAccountNameProvider, id: string, name: string | null) {
    const { claudeAccounts } = this.requireServices()
    return claudeAccounts.withSystemDefaultSignInStatus(claudeAccounts.renameAccount(id, name))
  }

  onChanged(
    listener: (snapshot: RuntimeAccountsStreamSnapshot) => void,
    onUsage?: (
      updates: AccountUsageUpdate[],
      legacy: AccountUsageUpdate[],
      revision: number
    ) => void
  ): () => void {
    return subscribeRuntimeAccountChanges(
      this.requireServices(),
      {
        stream: () => this.getStreamSnapshot(),
        dataAccounts: readStreamDataAccountsSnapshot
      },
      listener,
      onUsage
    )
  }

  private requireServices(): RuntimeAccountServices {
    if (!this.services) {
      throw this.hostAccounts.current
        ? Object.assign(
            new Error(hostAccountsManagedByDesktopMessage(this.hostAccounts.current.wslDistro)),
            { code: ACCOUNTS_MANAGED_BY_DESKTOP_ERROR_CODE }
          )
        : new Error('Account services are not configured on this runtime')
    }
    return this.services
  }
}
