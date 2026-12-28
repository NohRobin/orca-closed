import type { Translate } from '@/i18n/use-translate'
import type { WikiModelFailure } from '../../../../../shared/git-sources/wiki-search-model'

export function wikiModelFailureText(
  { code, detail = '' }: WikiModelFailure,
  t: Translate
): string {
  switch (code) {
    case 'url-invalid':
      return t(
        'settings.wikiSearch.failure.urlInvalid',
        'Enter the model server’s full address, such as http://litellm.internal:4000.'
      )
    case 'url-credentials':
      return t(
        'settings.wikiSearch.failure.urlCredentials',
        'Remove the user name or password from the address. Put the key in the key field.'
      )
    case 'external-address':
      return t(
        'settings.wikiSearch.failure.externalAddress',
        '{{host}} isn’t recognized as a company network address, so nothing was sent. If it is one, add the host name without its port to the ORCA_INTERNAL_MODEL_HOSTS environment variable and restart Orca.',
        { host: detail }
      )
    case 'redirect':
      return t(
        'settings.wikiSearch.failure.redirect',
        'The server sent the request on to another address, so Orca stopped. Enter the final address.'
      )
    case 'auth':
      return t(
        'settings.wikiSearch.failure.auth',
        'The server refused the key ({{status}}). Check the key and whether it may use this model.',
        { status: detail }
      )
    case 'not-found':
      return t(
        'settings.wikiSearch.failure.notFound',
        'The server has no such address or model ({{status}}). Check both names.',
        { status: detail }
      )
    case 'rejected':
      return t(
        'settings.wikiSearch.failure.rejected',
        'The server refused the request ({{status}}). Check the model name and that it is an embedding model.',
        { status: detail }
      )
    case 'busy':
      return t(
        'settings.wikiSearch.failure.busy',
        'The server is busy or over its request limit ({{status}}). Try again in a while.',
        { status: detail }
      )
    case 'server':
      return t(
        'settings.wikiSearch.failure.server',
        'The model server failed ({{status}}). Check that the model is running.',
        { status: detail }
      )
    case 'network':
      return t(
        'settings.wikiSearch.failure.network',
        'Can’t connect to the model server. Check the address, its port and the company network.'
      )
    case 'certificate':
      return t(
        'settings.wikiSearch.failure.certificate',
        'This computer doesn’t trust the server’s certificate. Install the company certificate, then restart Orca.'
      )
    case 'timeout':
      return t(
        'settings.wikiSearch.failure.timeout',
        'The model server didn’t answer in time. Check that the model is running.'
      )
    case 'bad-response':
      return t(
        'settings.wikiSearch.failure.badResponse',
        'The answer isn’t an embedding. Check that the address serves /v1/embeddings.'
      )
    case 'wrong-dimensions':
      return t(
        'settings.wikiSearch.failure.wrongDimensions',
        'The server answers with {{size}} dimensions, which isn’t the chosen model. Check the model name, or choose “Other model”.',
        { size: detail }
      )
    case 'settings-unreadable':
      return t(
        'settings.wikiSearch.failure.settingsUnreadable',
        'Orca can’t open the saved model settings. Enter them again.'
      )
    case 'storage':
      return t(
        'settings.wikiSearch.failure.storage',
        'Couldn’t save on this computer. Check the free disk space.'
      )
  }
}
