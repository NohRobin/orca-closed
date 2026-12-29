import type { Translate } from '@/i18n/use-translate'
import type { SessionOnlyCredentialStatus } from '../../../../shared/secure-storage/session-only-credential'

/** Why a value typed without OS encryption is gone after a restart, and what is used then. */
export function sessionOnlyNotice(
  status: SessionOnlyCredentialStatus,
  saved: 'api-key' | 'server-settings',
  t: Translate
): string {
  if (status.savedCopy === 'kept') {
    return t(
      'settings.credentials.savedCopyKeptNotice',
      'OS encryption is unavailable, so the new value was not saved to disk. It is used only while Orca stays open; after a restart, Orca goes back to the previously saved settings.'
    )
  }
  if (saved === 'api-key') {
    return t(
      'settings.credentials.sessionOnlyNotice',
      'OS encryption is unavailable, so this API key was not saved to disk. It stays active only while Orca stays open and must be entered again after a restart.'
    )
  }
  return status.savedCopy === 'removed'
    ? t(
        'settings.credentials.savedCopyRemovedNotice',
        'OS encryption is unavailable, so nothing was saved to disk, and the old unencrypted file was deleted. The address, model and API key must be entered again after a restart.'
      )
    : t(
        'settings.wikiSearch.sessionOnlyNotice',
        'OS encryption is unavailable, so the settings and API key were not saved to disk. They stay active only while Orca stays open and must be entered again after a restart.'
      )
}

/** Said when deleting a saved value failed, so nobody believes it is gone. */
export function credentialNotDeletedNotice(t: Translate): string {
  return t(
    'settings.credentials.notDeleted',
    'The saved value could not be deleted and is still there. Check that the .orca folder in the home folder can be opened, then try again.'
  )
}
