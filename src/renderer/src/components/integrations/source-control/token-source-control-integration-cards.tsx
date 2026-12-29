import { GiteaIcon } from '../../icons/GiteaIcon'
import { Trans } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  IntegrationCardDetails,
  IntegrationCardShell
} from '../presentation/integration-card-shell'
import {
  usePreflightCardStatuses,
  type ReviewProviderCardProps
} from './source-control-preflight-card-status'
import { i18n } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { tokenProviderStatusLabel } from './token-source-control-status'
import { GiteaServerUrlForm } from './GiteaServerUrlForm'
import { RecheckButton } from './cli-source-control-integration-cards'

// Why: placeholders keep env var names verbatim in every language; tags let translators move them.
const GITEA_ENV_NAMES = { tokenEnv: 'ORCA_GITEA_TOKEN', baseUrlEnv: 'ORCA_GITEA_API_BASE_URL' }
const GITEA_ENV_COMPONENTS = {
  tokenEnv: <span className="font-mono text-[11px]" />,
  baseUrlEnv: <span className="font-mono text-[11px]" />
}

export function GiteaIntegrationCard({
  pickedPreflight
}: ReviewProviderCardProps): React.JSX.Element {
  const t = useTranslate()
  const { statuses, unavailable, unreachableNote, canRecheck, host, refresh } =
    usePreflightCardStatuses('gitea', pickedPreflight)
  const status = unavailable ? 'unavailable' : statuses.giteaStatus
  const configured = status === 'configured'
  const target = host?.target ?? null
  const hostKey = !target
    ? 'pending'
    : target.kind === 'environment'
      ? `environment:${target.environmentId}`
      : 'local'

  return (
    <IntegrationCardShell
      icon={<GiteaIcon className="size-5" />}
      name="Gitea"
      actions={
        unreachableNote ? <RecheckButton onClick={canRecheck === false ? null : refresh} /> : null
      }
      description={
        unreachableNote ??
        (configured
          ? statuses.giteaAccount
            ? t(
                'auto.components.settings.token.source.control.integration.cards.0b5242f8a2',
                '{{value0}} · Pull requests and commit statuses',
                { value0: statuses.giteaAccount }
              )
            : statuses.giteaBaseUrl
              ? t(
                  'auto.components.settings.token.source.control.integration.cards.0b5242f8a2',
                  '{{value0}} · Pull requests and commit statuses',
                  { value0: statuses.giteaBaseUrl }
                )
              : t(
                  'auto.components.settings.token.source.control.integration.cards.52f75876be',
                  'Pull requests and commit statuses for detected repositories'
                )
          : t(
              'auto.components.settings.token.source.control.integration.cards.05863d2599',
              'Pull requests and commit statuses via the Gitea REST API.'
            ))
      }
      checking={status === 'checking'}
      statusTone={configured ? 'connected' : 'attention'}
      statusLabel={tokenProviderStatusLabel(
        {
          configured,
          hasAccount: Boolean(statuses.giteaAccount),
          status,
          optional: true
        },
        t
      )}
    >
      {status !== 'checking' && configured ? (
        <IntegrationCardDetails>
          <GiteaServerUrlForm
            key={hostKey}
            target={target}
            envOverrideActive={statuses.giteaBaseUrlFromEnv}
            onSaved={refresh}
          />
          {!statuses.giteaTokenConfigured ? (
            <p className="text-xs text-muted-foreground">
              <Trans
                i18n={i18n}
                defaults={t(
                  'settings.integrations.gitea.serverUrlOnlyNeedsToken',
                  'Only the server URL is saved. For private repositories or creating pull requests, also set the <tokenEnv>{{tokenEnv}}</tokenEnv> OS environment variable and restart Orca.',
                  GITEA_ENV_NAMES
                )}
                values={GITEA_ENV_NAMES}
                components={GITEA_ENV_COMPONENTS}
              />
            </p>
          ) : null}
        </IntegrationCardDetails>
      ) : null}
      {status !== 'checking' && !configured && !unreachableNote ? (
        <IntegrationCardDetails>
          <p className="text-xs text-muted-foreground">
            {status === 'unavailable' ? (
              t(
                'auto.components.settings.token.source.control.integration.cards.0613928cb3',
                'Gitea status is not available in this runtime yet.'
              )
            ) : status === 'not-configured' ? (
              <Trans
                i18n={i18n}
                defaults={
                  statuses.giteaTokenConfigured && !statuses.giteaBaseUrl
                    ? t(
                        'settings.integrations.gitea.tokenNeedsServerUrlMessage',
                        '<tokenEnv>{{tokenEnv}}</tokenEnv> is set. Enter your Gitea server URL below (or set the <baseUrlEnv>{{baseUrlEnv}}</baseUrlEnv> environment variable) so Orca only sends your token to your Gitea host.',
                        GITEA_ENV_NAMES
                      )
                    : t(
                        'settings.integrations.gitea.configureServerUrlMessage',
                        'Entering the Gitea server URL below only connects public repositories. For private repositories or creating pull requests, set the <tokenEnv>{{tokenEnv}}</tokenEnv> OS environment variable separately and restart Orca (or set <baseUrlEnv>{{baseUrlEnv}}</baseUrlEnv>).',
                        GITEA_ENV_NAMES
                      )
                }
                values={GITEA_ENV_NAMES}
                components={GITEA_ENV_COMPONENTS}
              />
            ) : status === 'unreachable' ? (
              t(
                'settings.integrations.gitea.unreachableMessage',
                'No Gitea server answered at {{url}}. Check that the address is right and the server is on.',
                { url: statuses.giteaBaseUrl?.replace(/\/api\/v1$/i, '') ?? '' }
              )
            ) : statuses.giteaAuthFailure === 'forbidden' ? (
              t(
                'settings.integrations.gitea.permissionDeniedMessage',
                'Your Gitea token was accepted, but it does not have enough permissions (403). Check your repository permissions and token scope.'
              )
            ) : (
              t(
                'auto.components.settings.token.source.control.integration.cards.19fb419c12',
                'Gitea could not verify your token (401). Check the ORCA_GITEA_TOKEN OS environment variable and server URL, then restart Orca.'
              )
            )}
          </p>
          {status !== 'unavailable' ? (
            <GiteaServerUrlForm
              key={hostKey}
              target={target}
              envOverrideActive={statuses.giteaBaseUrlFromEnv}
              onSaved={refresh}
            />
          ) : null}
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={refresh}>
              {t(
                'auto.components.settings.token.source.control.integration.cards.793a06e899',
                'Re-check'
              )}
            </Button>
          </div>
        </IntegrationCardDetails>
      ) : null}
    </IntegrationCardShell>
  )
}
