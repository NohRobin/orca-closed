import type { HostedReviewProvider } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type {
  LocalizedHostedReviewCopy,
  SupportedHostedReviewCopyProvider
} from '@/i18n/hosted-review-localized-copy'

export function authRequiredDetail(
  _provider: SupportedHostedReviewCopyProvider,
  _copy: LocalizedHostedReviewCopy,
  t: Translate = translate
): string {
  // Token alone no longer authenticates: the token is only sent to the configured server origin.
  return t(
    'sourceControl.createReviewFailure.authRequiredGitea',
    'Gitea is not authenticated. Next step: set ORCA_GITEA_TOKEN and your Gitea server URL in Settings > Integrations (or ORCA_GITEA_API_BASE_URL) in this environment.'
  )
}

/** Short sign-in step for space-constrained surfaces like the Create PR dropdown hint. */
export function hostedReviewSignInHint(
  _provider: HostedReviewProvider | undefined,
  t: Translate = translate
): string {
  return t(
    'sourceControl.createReviewFailure.signInHintGitea',
    'Set ORCA_GITEA_TOKEN and your Gitea server URL in Settings > Integrations'
  )
}
