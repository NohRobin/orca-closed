import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { agentSessionSetupFor } from '../../../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import type { AgentSessionAccountKind } from '../../../../../shared/agent-session/failures/agent-session-availability'
import type { AgentSessionFailureFact } from '../../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureSentence } from '../../../../../shared/agent-session/failures/agent-session-failure-words'
import {
  MODEL_CONNECTION_SETTINGS_SECTION_ID,
  openAgentSettingsAction
} from '@/components/settings/navigation/open-agent-settings'
import {
  isNativeChatSignInFailureKind,
  type NativeChatHostSetup,
  type NativeChatSignIn
} from './native-chat-host-setup'

export type NativeChatSignInButton = {
  label: string
  /** Where the press goes: the button's tooltip and accessible description. */
  description: string
  busy: boolean
  onClick: () => void
}

export type NativeChatSignInNoticeView = {
  signedIn: boolean
  button: NativeChatSignInButton | null
  /** Replaces the sentence where Sign in needs a step it can't do itself, so the step never hides in a tooltip. */
  steps?: string
}

export function nativeChatNotSignedInSentence(
  agentName: string,
  t: Translate = translate,
  setup?: Pick<
    NativeChatHostSetup,
    'signInAccountLabel' | 'switchedToSignInAccount' | 'hostLabel'
  > | null
): string {
  const account = setup?.signInAccountLabel?.trim()
  if (account) {
    if (setup?.switchedToSignInAccount) {
      return t(
        'components.native-chat.signInNotice.switchedAccountNotSignedIn',
        "Orca switched this chat to {{account}}, which isn't signed in.",
        { account }
      )
    }
    return t(
      'components.native-chat.signInNotice.notSignedInOnAccount',
      "{{agent}} isn't signed in on {{account}}.",
      { agent: agentName, account }
    )
  }
  const host = setup?.hostLabel?.trim()
  if (host) {
    return t(
      'components.native-chat.signInNotice.notSignedInOnHost',
      "{{agent}} isn't signed in on {{host}}.",
      { agent: agentName, host }
    )
  }
  return t('components.native-chat.signInNotice.notSignedIn', "{{agent}} isn't signed in.", {
    agent: agentName
  })
}

/** The host's words for a not-signed-in failure when they say more than its standard sentence
 *  (a provider's diagnostic, an older host's advice): kept behind Details, never dropped. */
export function nativeChatSignInHostWords(
  text: string | undefined,
  fact: AgentSessionFailureFact,
  agentName: string | undefined
): string | undefined {
  const words = text?.trim()
  if (!words) {
    return undefined
  }
  const context = agentName ? { agentName } : {}
  const standard = (['row', 'rejection'] as const).flatMap((surface) =>
    [context, { ...context, messageSubmitted: false }, { ...context, retryControl: true }].map(
      (wording) => agentSessionFailureSentence(fact, surface, wording)
    )
  )
  return standard.includes(words) ? undefined : words
}

/** The one action that fixes `kind` on the chat's host, shared by notices and transcript rows. */
export function nativeChatSetupAction(
  kind: string | undefined,
  setup: NativeChatHostSetup | null | undefined,
  t: Translate = translate
): { label: string; primary: true; disabled: boolean; onClick: () => void } | undefined {
  const signIn = setup?.signIn
  if (signIn && !signIn.signedIn && isNativeChatSignInFailureKind(kind, signIn)) {
    return {
      label: signIn.signingIn
        ? t('components.native-chat.claudeSignIn.signingIn', 'Signing in…')
        : t('accounts.claude.signIn', 'Sign in'),
      primary: true,
      disabled: signIn.signingIn,
      onClick: signIn.signIn
    }
  }
  const install = setup?.install
  if (install && kind === 'cliMissing') {
    return {
      label:
        install.phase === 'open-location'
          ? t('components.native-chat.install.openInstallerLocation', 'Open installer location')
          : t('components.native-chat.install.cliRecheck', 'Check again'),
      primary: true,
      disabled: install.busy,
      onClick: install.run
    }
  }
  if (kind === 'agentCommandNotRunnable' || kind === 'claudeAccountFolderMissing') {
    return { ...openAgentSettingsAction(setup?.host, t), primary: true }
  }
  if (kind === 'notSignedIn' || kind === 'modelNotSelected') {
    // The check runs on this computer only, so another host's chat opens the page itself.
    const section =
      setup?.host?.kind === 'environment' ? undefined : MODEL_CONNECTION_SETTINGS_SECTION_ID
    return { ...openAgentSettingsAction(setup?.host, t, section), primary: true }
  }
  return undefined
}

/** The one-line sign-in notice, or null where this chat has no Sign in, so the notice keeps the sentence that says how. */
export function nativeChatSignInNoticeView(
  input: {
    kind: string | undefined
    /** Agent id or display name. */
    agent: string | undefined
    account?: AgentSessionAccountKind
    setup: NativeChatHostSetup | null | undefined
  },
  t: Translate = translate
): NativeChatSignInNoticeView | null {
  if (input.kind !== 'notSignedIn') {
    return null
  }
  const entry = agentSessionSetupFor(input.agent)
  const signIn = input.setup?.signIn
  if (!signIn) {
    return null
  }
  if (signIn.signedIn) {
    return { signedIn: true, button: null }
  }
  const slashCommand =
    signIn.loginCommand && entry && 'slashCommand' in entry ? entry.slashCommand : null
  return {
    signedIn: false,
    button: {
      label: signIn.signingIn
        ? t('components.native-chat.claudeSignIn.signingIn', 'Signing in…')
        : t('components.native-chat.signInNotice.signIn', 'Sign in'),
      description: signInDescription(entry, signIn, t),
      busy: signIn.signingIn,
      onClick: signIn.signIn
    },
    ...(slashCommand
      ? {
          // The icon and button say it isn't signed in; one line must fit at the narrowest chat.
          steps: t(
            'components.native-chat.signInNotice.thenSlashCommand',
            'Sign in, then type {{slashCommand}}.',
            { slashCommand }
          )
        }
      : {})
  }
}

function signInDescription(
  entry: ReturnType<typeof agentSessionSetupFor>,
  signIn: NativeChatSignIn,
  t: Translate
): string {
  if (!signIn.loginCommand) {
    return t(
      'components.native-chat.signInNotice.signsInClaudeAccount',
      'Signs in this Claude account'
    )
  }
  // Claude's system login is a wrapper script; name the command the user would recognize if raw.
  const command =
    entry?.agent === 'claude' && signIn.loginCommand.includes('ORCA_CLAUDE_INJECTED_CONFIG_DIR')
      ? entry.loginCommand.join(' ')
      : signIn.loginCommand
  return t('components.native-chat.signInNotice.runsCommand', 'Runs {{command}} in a terminal', {
    command
  })
}
