import { afterAll, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'

import { isLocalNotificationsPaneVisible } from '../notifications/notifications-search'
import { buildSettingsNavigationMetadata } from '../navigation/useSettingsNavigationMetadata'
import { matchesSettingsSearch } from '../search/settings-search'

describe('Remaining settings search keywords and gates across locales', () => {
  afterAll(async () => {
    await setRendererUiLanguage('en')
  })

  it('excludes local-only notification search entries on remote host scopes', async () => {
    await setRendererUiLanguage('en')
    const localHost = { kind: 'local' as const }
    const remoteHost = { kind: 'environment' as const, environmentId: 'remote-ssh' }

    const remoteNotificationsEntries =
      buildSettingsNavigationMetadata({
        isMac: true,
        isWindows: false,
        isWebClient: false,
        repos: [],
        showLocalNotifications: isLocalNotificationsPaneVisible({
          isWebClient: false,
          pickedHost: remoteHost,
          defaultHost: localHost
        })
      }).find((section) => section.id === 'notifications')?.searchEntries ?? []

    expect(matchesSettingsSearch('hidden workspaces', remoteNotificationsEntries)).toBe(false)
    expect(matchesSettingsSearch('Terminal bell', remoteNotificationsEntries)).toBe(true)

    const localNotificationsEntries =
      buildSettingsNavigationMetadata({
        isMac: true,
        isWindows: false,
        isWebClient: false,
        repos: [],
        showLocalNotifications: isLocalNotificationsPaneVisible({
          isWebClient: false,
          pickedHost: localHost,
          defaultHost: remoteHost
        })
      }).find((section) => section.id === 'notifications')?.searchEntries ?? []

    expect(matchesSettingsSearch('hidden workspaces', localNotificationsEntries)).toBe(true)
  })
})
