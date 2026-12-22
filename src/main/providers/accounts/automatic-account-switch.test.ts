import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { installClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { ClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-router'
import { claudeStateFile } from '../../claude-accounts/sign-in/claude-account-folder'
import { agentSessionRecordFixture } from '../../native-chat/testing/agent-session-record-test-fixture'
import { fetchInactiveClaudeAccountUsage } from '../../rate-limits/providers/claude/claude-managed-account-usage'
import { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import { MANAGED_ACCOUNT_LANES, switchAccountAfterLimit } from './automatic-account-switch'

vi.mock('../../rate-limits/providers/claude/claude-managed-account-usage', () => ({
  fetchInactiveClaudeAccountUsage: vi.fn()
}))

const NOW = 1_800_000_000_000
const HOUR = 60 * 60_000

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.mocked(fetchInactiveClaudeAccountUsage).mockReset()
  installClaudeProfileRouter(undefined)
})

it('does not cache a Claude stale-token check reading so a later switch within 30 min still picks that idle account', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-switch-claude-stale-'))
  try {
    const ids = ['first', 'idle']
    let settings = {
      ...getDefaultSettings(root),
      automaticAccountSwitching: true,
      claudeManagedAccounts: ids.map((id) => ({
        id,
        email: `${id}@example.test`,
        authMethod: 'subscription-oauth' as const,
        managedAuthPath: '',
        createdAt: NOW - HOUR,
        updatedAt: NOW - HOUR,
        lastAuthenticatedAt: NOW - HOUR
      })),
      activeClaudeManagedAccountId: 'first',
      activeClaudeManagedAccountIdsByRuntime: { host: 'first', wsl: {} },
      providerAccountOrder: { claude: ids }
    }
    const router = new ClaudeProfileRouter({
      getSettings: () => settings,
      dataRoot: root,
      userHome: root,
      env: {}
    })
    installClaudeProfileRouter(router)
    const firstHome = router.accountHome('first')
    const projects = join(firstHome, 'projects')
    const transcriptPath = join(projects, 'session.jsonl')
    mkdirSync(projects, { recursive: true })
    writeFileSync(transcriptPath, '{}\n')
    for (const id of ids) {
      const folder = router.accountHome(id)
      mkdirSync(folder, { recursive: true })
      writeFileSync(
        claudeStateFile(folder, root),
        JSON.stringify({ oauthAccount: { emailAddress: `${id}@example.test` } })
      )
      writeFileSync(
        join(folder, '.credentials.json'),
        JSON.stringify({ claudeAiOauth: { accessToken: 'fixture-only' } })
      )
      if (id !== 'first') {
        symlinkSync(projects, join(folder, 'projects'), 'junction')
      }
    }
    vi.mocked(fetchInactiveClaudeAccountUsage).mockResolvedValue({
      provider: 'claude',
      session: null,
      weekly: null,
      updatedAt: NOW,
      error: 'Claude usage updates the next time Claude runs.',
      status: 'error',
      usageMetadata: { failureKind: 'stale-token' }
    })
    const rateLimits = new RateLimitService()
    rateLimits.setProviderUsagePolicyResolver(() => 'enabled')
    rateLimits.setClaudeOAuthUsageEnabledResolver(() => true)
    rateLimits.setInactiveClaudeAccountsResolver(() => [{ id: 'idle' }])
    const home = { variable: 'CLAUDE_CONFIG_DIR' as const, path: firstHome }
    const runSwitch = (turnItemId: string, now: number) =>
      switchAccountAfterLimit(
        {
          provider: 'claude',
          cuts: [
            {
              id: 'chat-claude',
              record: agentSessionRecordFixture({
                sessionId: 'chat-claude',
                provider: 'claude',
                accountHome: home
              }),
              home,
              cut: {
                chain: 0,
                fence: 1,
                turnItemId,
                turnEndedAt: now - 1_000,
                resetsAt: now + HOUR
              }
            }
          ],
          isCurrent: () => true,
          commitAtCut: async (_cut, run) => run()
        },
        {
          lane: MANAGED_ACCOUNT_LANES.claude,
          settings: () => settings,
          saveState: (patch) => {
            settings = { ...settings, ...patch }
          },
          rateLimits,
          launchEnv: () => ({}),
          launchHome: async () => home,
          transcript: async () => transcriptPath,
          canPrepare: () => true,
          select: async (id, beforeCommit) => {
            beforeCommit(() => true)
            settings = {
              ...settings,
              activeClaudeManagedAccountId: id,
              activeClaudeManagedAccountIdsByRuntime: { host: id, wsl: {} }
            }
            return { activeAccountId: id }
          },
          now: () => now
        }
      )

    expect(await runSwitch('turn-1', NOW)).toMatchObject({ movedTo: 'idle@example.test' })
    expect(fetchInactiveClaudeAccountUsage).not.toHaveBeenCalled()

    settings = {
      ...settings,
      activeClaudeManagedAccountId: 'first',
      activeClaudeManagedAccountIdsByRuntime: { host: 'first', wsl: {} },
      accountCooldowns: {}
    }
    expect(await runSwitch('turn-2', NOW + 60_000)).toMatchObject({ movedTo: 'idle@example.test' })
    expect(fetchInactiveClaudeAccountUsage).not.toHaveBeenCalled()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
