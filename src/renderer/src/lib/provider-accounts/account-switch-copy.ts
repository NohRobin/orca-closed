// What the running-session switch dialog, its toasts and its setting say for each agent whose
// terminals restart onto a newly selected account.

import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type AccountSwitchAgent = 'claude'

export type AccountSwitchCopy = {
  agent: AccountSwitchAgent
  /** The dialog's description. `fresh`: listed sessions whose conversation Orca doesn't know. */
  body: (args: { count: number; fresh: number; previous: string; next: string }) => string
  reviewBody: (count: number, next: string) => string
  listLabel: string
  session: string
  /** Why a listed session can't move, or what its restart does differently. */
  reasonLabel: (reason: string) => string | undefined
  restarting: (count: number, account: string) => string
  /** For agents that restart without a known conversation, by starting a new one. */
  freshRestarts?: (count: number) => string
  hostAsk: (count: number, previous: string) => string
  stranded: (count: number, previous: string) => string
  settingTitle: string
  settingDescription: string
  updateFailed: string
}

export function claudeAccountSwitchCopy(t: Translate = translate): AccountSwitchCopy {
  return {
    agent: 'claude',
    body: ({ count, previous, next }) =>
      t(
        'accounts.claude.switchSessions.body',
        '{{count}} Claude sessions are still running on {{previous}}. Restarting continues each conversation on {{next}}. Busy sessions stop their current work and restart now.',
        {
          count,
          previous,
          next,
          defaultValue_one:
            '{{count}} Claude session is still running on {{previous}}. Restarting continues the conversation on {{next}}. Busy sessions stop their current work and restart now.'
        }
      ),
    reviewBody: (count, next) =>
      t(
        'accounts.claude.switchSessions.reviewBody',
        "{{count}} Claude sessions weren't moved to {{next}}.",
        { count, next, defaultValue_one: "{{count}} Claude session wasn't moved to {{next}}." }
      ),
    listLabel: t('accounts.claude.switchSessions.listLabel', 'Claude sessions to restart'),
    session: t('accounts.claude.switchSessions.session', 'Claude session'),
    reasonLabel: (reason) => {
      switch (reason) {
        case 'wsl-terminal':
          return t('accounts.claude.switchSessions.reasonWsl', 'WSL terminal')
        case 'own-folder':
          return t('accounts.claude.switchSessions.reasonOwnFolder', 'Uses your own Claude folder')
        case 'unknown-account':
          return t('accounts.claude.switchSessions.reasonUnknownAccount', 'Account unknown')
        case 'no-session':
          return t('accounts.claude.switchSessions.reasonNoSession', "Can't resume")
        case 'hooks-off':
          return t('accounts.claude.switchSessions.reasonHooksOff', 'Claude status hooks are off')
        case 'shared-session':
          return t(
            'accounts.claude.switchSessions.reasonSharedSession',
            'Also open in another pane'
          )
        default:
          return undefined
      }
    },
    restarting: (count, account) =>
      count === 1
        ? t(
            'accounts.claude.switchSessions.restartingOne',
            'Restarting 1 Claude session on {{account}}',
            { account }
          )
        : t(
            'accounts.claude.switchSessions.restartingOther',
            'Restarting {{count}} Claude sessions on {{account}}',
            { count, account }
          ),
    hostAsk: (count, previous) =>
      count === 1
        ? t(
            'accounts.claude.switchSessions.hostAskOne',
            '1 Claude session is still on {{previous}}.',
            { previous }
          )
        : t(
            'accounts.claude.switchSessions.hostAskOther',
            '{{count}} Claude sessions are still on {{previous}}.',
            { count, previous }
          ),
    stranded: (count, previous) =>
      count === 1
        ? t(
            'accounts.claude.switchSessions.strandedOne',
            '1 Claude session may still be on {{previous}}. Restart it manually to switch.',
            { previous }
          )
        : t(
            'accounts.claude.switchSessions.strandedOther',
            '{{count}} Claude sessions may still be on {{previous}}. Restart them manually to switch.',
            { count, previous }
          ),
    settingTitle: t('accounts.claude.switchSessions.settingTitle', 'Running Claude terminals'),
    settingDescription: t(
      'accounts.claude.switchSessions.settingDescription',
      'Idle sessions resume on the new account. You can restart busy sessions manually.'
    ),
    updateFailed: t(
      'auto.components.settings.AccountsPane.2743cdc0af',
      'Claude account update failed.'
    )
  }
}
