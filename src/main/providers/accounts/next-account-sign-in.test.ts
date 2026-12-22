import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { ClaudeManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { ClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-router'
import { claudeStateFile } from '../../claude-accounts/sign-in/claude-account-folder'
import { readClaudeOAuthCredentials } from '../../rate-limits/providers/claude/claude-oauth-credentials'
import { claudeRecoveryLogin } from './next-account-sign-in'

vi.mock('../../rate-limits/providers/claude/claude-oauth-credentials', () => ({
  readClaudeOAuthCredentials: vi.fn()
}))

it('admits a System default login stored only in the launch override’s Keychain scope', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-next-account-keychain-'))
  const scopedHome = join(root, 'launch-override')
  const settings = getDefaultSettings(root)
  const router = new ClaudeProfileRouter({
    getSettings: () => settings,
    dataRoot: root,
    userHome: root,
    env: { CLAUDE_CONFIG_DIR: join(root, 'configured-home') }
  })
  const account: ClaudeManagedAccount = {
    id: 'account-a',
    email: 'work@example.test',
    authMethod: 'subscription-oauth',
    managedAuthPath: '',
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1
  }
  try {
    mkdirSync(scopedHome)
    writeFileSync(
      claudeStateFile(scopedHome, root),
      JSON.stringify({ oauthAccount: { emailAddress: account.email } })
    )
    vi.mocked(readClaudeOAuthCredentials).mockImplementation(async (options) =>
      options?.keychainConfigDir === scopedHome
        ? { token: 'fixture-only', hasRefreshableCredentials: false, source: 'scoped-keychain' }
        : { token: null, hasRefreshableCredentials: false, source: 'none' }
    )

    const readLogin = claudeRecoveryLogin(router, { CLAUDE_CONFIG_DIR: ` ${scopedHome} ` })
    const login = await readLogin(account)
    expect(login).toMatchObject({ covered: true, home: scopedHome })
    expect(await login.checkLogin?.()).toBe(true)
  } finally {
    vi.mocked(readClaudeOAuthCredentials).mockReset()
    rmSync(root, { recursive: true, force: true })
  }
})
