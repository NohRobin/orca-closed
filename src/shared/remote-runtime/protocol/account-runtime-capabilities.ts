export const CLAUDE_RESET_GRANT_RUNTIME_CAPABILITY = 'accounts.claude-reset-grant.v1' as const
export const ACCOUNT_IMPORT_RUNTIME_CAPABILITY = 'accounts.import-host-credentials.v1' as const
// Why: `orca account add claude` signs in to an account folder the host creates first.
export const CLAUDE_SIGN_IN_RUNTIME_CAPABILITY = 'accounts.claude-sign-in.v1' as const
export const DATA_ACCOUNT_RUNTIME_CAPABILITY = 'accounts.managed-data-profiles.v1' as const
// Why separate: hosts with these accounts may still refuse a phone's switch between them.
export const PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY =
  'accounts.phone-provider-switch.v1' as const
// Why: a paired client adds a Claude account whose login runs on this host (#20009).
export const HOST_ACCOUNT_SIGN_IN_RUNTIME_CAPABILITY = 'accounts.host-sign-in.v1' as const
// Why: older hosts drop an unknown accountId and would add a second account instead of re-authenticating.
export const HOST_ACCOUNT_REAUTH_RUNTIME_CAPABILITY = 'accounts.host-sign-in-reauth.v1' as const
// Why separate: the two above shipped before phones could call the sign-in; Windows hosts never advertise it.
export const MOBILE_HOST_ACCOUNT_SIGN_IN_RUNTIME_CAPABILITY =
  'accounts.mobile-host-sign-in.v1' as const

export const ACCOUNT_RUNTIME_CAPABILITIES = [
  ACCOUNT_IMPORT_RUNTIME_CAPABILITY,
  CLAUDE_SIGN_IN_RUNTIME_CAPABILITY,
  DATA_ACCOUNT_RUNTIME_CAPABILITY,
  PHONE_PROVIDER_ACCOUNT_SWITCH_RUNTIME_CAPABILITY,
  CLAUDE_RESET_GRANT_RUNTIME_CAPABILITY,
  HOST_ACCOUNT_SIGN_IN_RUNTIME_CAPABILITY,
  HOST_ACCOUNT_REAUTH_RUNTIME_CAPABILITY,
  MOBILE_HOST_ACCOUNT_SIGN_IN_RUNTIME_CAPABILITY
] as const

export const USAGE_POLLER_REQUIRED_CAPABILITIES: ReadonlySet<string> = new Set([
  CLAUDE_RESET_GRANT_RUNTIME_CAPABILITY
])
