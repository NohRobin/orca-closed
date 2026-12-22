/** The selected host predates saving usage keys over RPC; nothing was stored anywhere. */
export class UsageCredentialsHostOutdatedError extends Error {
  constructor() {
    super('This host needs a newer Orca to save usage keys.')
    this.name = 'UsageCredentialsHostOutdatedError'
  }
}
