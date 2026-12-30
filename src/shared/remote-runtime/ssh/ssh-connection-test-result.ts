import type { SshConnectionState } from './ssh-types'

export type SshConnectionTestResult = {
  success: boolean
  error?: string
  state?: SshConnectionState
  /** SSH works, but this install can't set up Orca on the host, so Connect would fail. */
  serverFilesMissing?: boolean
}
