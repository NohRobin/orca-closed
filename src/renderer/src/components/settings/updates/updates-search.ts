import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import type { SettingsSearchEntry } from '../search/settings-search'
import { translateSearchKeyword } from '../search/settings-search-keywords'
export const getRemoteServerUpdatesSearchEntry = createLocalizedCatalog(
  (): SettingsSearchEntry => ({
    title: translate(
      'auto.components.settings.GeneralRemoteServerUpdates.fdd271abf0',
      'Remote Orca servers'
    ),
    description: translate(
      'auto.components.settings.GeneralRemoteServerUpdates.description',
      'Check and update paired Orca servers from this client.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.AccountsPane.accountScopeRemoteServerUnnamed',
        'Remote server'
      ),
      ...translateSearchKeyword('settings.about.servers.updateAll', 'Update all'),
      ...translateSearchKeyword('auto.components.settings.mobile.pane.search.5e8fda4d7f', 'paired'),
      ...translateSearchKeyword('auto.components.settings.general.search.9e86ccd05c', 'version')
    ]
  })
)
