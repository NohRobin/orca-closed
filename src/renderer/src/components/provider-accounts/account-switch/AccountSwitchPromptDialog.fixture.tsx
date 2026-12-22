import { defineFixture } from '../../../component-fixtures/component-fixture'
import { claudeAccountSwitchCopy } from '@/lib/provider-accounts/account-switch-copy'
import type { AccountSwitchPrompt } from '@/lib/provider-accounts/account-switch-prompt'
import AccountSwitchPromptDialog from './AccountSwitchPromptDialog'

const LEAF_A = '11111111-1111-4111-8111-111111111111'

const rows = {
  worktreesByRepo: {
    'repo-1': [
      { id: 'wt-api', repoId: 'repo-1', path: '/src/api', branch: 'refs/heads/fix-auth' },
      { id: 'wt-web', repoId: 'repo-1', path: '/src/web', branch: 'refs/heads/main' }
    ]
  },
  tabsByWorktree: {
    'wt-api': [],
    'wt-web': []
  }
}
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dialog's rows read only these fields.
const store = rows as never

const session = (ptyId: string, worktreeId: string, tabId: string, leafId: string) => ({
  ptyId,
  worktreeId,
  tabId,
  leafId
})

const one: AccountSwitchPrompt = {
  id: 1,
  sessions: {
    onAccount: [session('pty-a', 'wt-api', 'tab-a', LEAF_A)],
    elsewhere: [],
    cantMove: []
  },
  previousAccountLabel: 'work@example.com',
  nextAccountLabel: 'personal@example.com'
}

// Claude's dialog, now drawn by the same component.
export const claudeOne = defineFixture({
  store,
  render: () => (
    <AccountSwitchPromptDialog prompt={one} copy={claudeAccountSwitchCopy()} onAnswer={() => {}} />
  )
})
