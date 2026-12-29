/** What a save without OS encryption did: the value lives in memory until the app closes. */
export type SessionOnlyCredentialStatus = {
  sessionOnly?: true
  /** What became of an older saved copy: an encrypted one is used again after a restart, an
   *  unencrypted one was deleted. Absent when there was none. */
  savedCopy?: 'kept' | 'removed'
}

export type OpenCodeGoCredentialStatus = SessionOnlyCredentialStatus & { apiKeyConfigured: boolean }
