import type { Dispatch, SetStateAction } from 'react'

import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { FeatureInteractionId } from '../../../../../shared/feature-education/interactions/feature-interaction-catalog'
import type { ClaudeRateLimitAccountsState } from '../../../../../shared/agent-accounts/managed-account-types'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { getProviderAccountActiveIdForView } from '../../provider-accounts/provider-account-visibility'
import type { ProviderAccountAction, ClaudeAccountActionRunner } from './accounts-pane-types'
import type { LocalAccountRuntime } from '../../../lib/provider-accounts/account-runtime-label'
import {
  getClaudeAccountErrorDescription,
  isClaudeAccountCancellation
} from '../../../lib/provider-accounts/provider-account-action-errors'
import { getClaudeAccountLabel } from '@/lib/provider-accounts/claude-account-label'
import { handleRunningClaudeSessionsAfterSwitch } from '@/lib/provider-accounts/claude-account-switch-sessions'
import { createAccountRenameRunner, type AccountRenameContext } from './account-rename-runner'

type ClaudeActionContext = {
  /** Host whose roster the action writes. */
  accountOwner: RuntimeClientTarget
  accountRuntime: LocalAccountRuntime
  isRemoteAccountScope: boolean
  claudeAccounts: ClaudeRateLimitAccountsState
  setClaudeAccounts: Dispatch<SetStateAction<ClaudeRateLimitAccountsState>>
  setClaudeAction: Dispatch<SetStateAction<ProviderAccountAction>>
  fetchSettings: () => Promise<void>
  recordFeatureInteraction: (featureId: FeatureInteractionId) => void
  /** False once the pane shows a different account owner than this action targeted. */
  isCurrentAccountOwner: () => boolean
}

export function createClaudeAccountActionRunner(
  context: ClaudeActionContext
): ClaudeAccountActionRunner {
  const {
    accountOwner,
    accountRuntime,
    claudeAccounts,
    fetchSettings,
    isCurrentAccountOwner,
    isRemoteAccountScope,
    recordFeatureInteraction,
    setClaudeAccounts,
    setClaudeAction
  } = context
  const syncClaudeAccounts = async (next: ClaudeRateLimitAccountsState): Promise<void> => {
    if (isCurrentAccountOwner()) {
      setClaudeAccounts(next)
    }
    if (!isRemoteAccountScope) {
      await fetchSettings()
    }
  }

  return async (action, operation, actionRuntime = accountRuntime): Promise<void> => {
    const previousActiveAccountId = getProviderAccountActiveIdForView(claudeAccounts, actionRuntime)
    setClaudeAction(action)
    try {
      const { runningSessions, ...next } = await operation()
      await syncClaudeAccounts(next)
      recordFeatureInteraction('claude-account-switching')
      const nextActiveAccountId = getProviderAccountActiveIdForView(next, actionRuntime)
      const switched = previousActiveAccountId !== nextActiveAccountId
      const showUpdatedToast = (): void => {
        toast.info(
          translate('auto.components.settings.AccountsPane.f921d32606', 'Claude account updated.'),
          {
            description: switched
              ? translate(
                  'accounts.claude.nextLaunch',
                  '{{value0}} → {{value1}}. The next Claude terminal you start uses it. Running Claude terminals keep their account.',
                  {
                    value0: getClaudeAccountLabel(claudeAccounts, previousActiveAccountId),
                    value1: getClaudeAccountLabel(next, nextActiveAccountId)
                  }
                )
              : translate(
                  'accounts.claude.added',
                  'Account added. Select it to use it for the next Claude you start.'
                )
          }
        )
      }
      // A server's report counts even when this view already showed the account it switched to.
      if (switched || runningSessions) {
        void handleRunningClaudeSessionsAfterSwitch({
          owner: accountOwner,
          target: actionRuntime,
          before: { state: claudeAccounts, accountId: previousActiveAccountId },
          after: { state: next, accountId: nextActiveAccountId },
          ...(runningSessions ? { hostMove: runningSessions } : {})
        }).then((outcome) => {
          if (outcome === 'show-confirmation' && switched) {
            showUpdatedToast()
          }
        })
      } else if (action === 'adding') {
        showUpdatedToast()
      }
    } catch (error) {
      if (isClaudeAccountCancellation(error)) {
        return
      }
      toast.error(
        translate(
          'auto.components.settings.AccountsPane.2743cdc0af',
          'Claude account update failed.'
        ),
        {
          description: getClaudeAccountErrorDescription(error)
        }
      )
    } finally {
      setClaudeAction('idle')
    }
  }
}

export function createAccountsPaneRunners(context: ClaudeActionContext & AccountRenameContext): {
  runClaudeAccountAction: ClaudeAccountActionRunner
  renameAccount: ReturnType<typeof createAccountRenameRunner>
} {
  return {
    runClaudeAccountAction: createClaudeAccountActionRunner(context),
    renameAccount: createAccountRenameRunner(context)
  }
}
