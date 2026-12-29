export type AgentInstallerLocationKind = 'url' | 'path'

export type AgentInstallerLocationRejectionReason =
  | 'external-address'
  | 'invalid-location'
  | 'not-found'
  | 'open-failed'

export type AgentInstallerLocationInfo =
  | {
      configured: true
      kind: AgentInstallerLocationKind
      /** Displayable configured folder path or internal URL (never contains credentials). */
      location: string
    }
  | {
      configured: false
      /** Set when an administrator configured a value that failed internal/safety validation. */
      rejectedReason?: 'external-address' | 'invalid-location'
    }

export type AgentInstallerOpenResult =
  | {
      ok: true
      action: 'opened-url' | 'opened-folder' | 'revealed-file'
      location: string
    }
  | {
      ok: false
      reason: 'not-configured' | AgentInstallerLocationRejectionReason
    }
