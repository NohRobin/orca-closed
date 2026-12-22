import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { removeClaudeProviderAccount } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { Button } from '../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../ui/dialog'
import type { AccountsPaneSectionModel, RemoveAccountTarget } from './accounts-pane-types'
import { getManagedAccountInlineLabel } from '../../../../../shared/agent-accounts/managed-account-display-names'

function removalAccountLabel(
  accounts: readonly { id: string; email: string; displayName?: string }[],
  target: RemoveAccountTarget | null
): string {
  const account = target ? accounts.find((entry) => entry.id === target.id) : undefined
  return account ? getManagedAccountInlineLabel(account) : ''
}

export function renderAccountsRemovalDialogs(
  model: AccountsPaneSectionModel,
  removeClaudeTarget: RemoveAccountTarget | null,
  t: Translate = translate
): React.JSX.Element {
  const {
    runClaudeAccountAction,
    setRemoveClaudeTarget,
    accountOwner,
    accountRuntimeSentenceLabel,
    claudeAccounts
  } = model
  return (
    <Dialog
      open={removeClaudeTarget !== null}
      onOpenChange={(open) => !open && setRemoveClaudeTarget(null)}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {t('auto.components.settings.AccountsPane.63843e37e2', 'Remove Claude Account?')}
          </DialogTitle>
          <DialogDescription>
            <span className="block font-medium text-foreground">
              {removalAccountLabel(claudeAccounts.accounts, removeClaudeTarget)}
            </span>
            {t(
              'settings.accounts.claudeRemoveProfile',
              "Orca deletes this account's own Claude folder and the sign-in saved in it on {{host}}. Your System default login and chat history shared with it stay. If it is selected, the next Claude you start uses System default.",
              { host: accountRuntimeSentenceLabel }
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setRemoveClaudeTarget(null)}>
            {t('auto.components.settings.AccountsPane.dbb9626ed1', 'Cancel')}
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              const target = removeClaudeTarget
              if (!target) {
                return
              }
              setRemoveClaudeTarget(null)
              void runClaudeAccountAction(
                `remove:${target.id}`,
                () => removeClaudeProviderAccount(accountOwner, target.id),
                target.runtime
              )
            }}
          >
            {t('auto.components.settings.AccountsPane.699680a328', 'Remove account')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
