import type { GitSourceErrorCode } from '../../shared/git-sources/git-sources'

/** `code` crosses the RPC boundary, so clients word the failure in their own language. */
export class GitSourceError extends Error {
  constructor(
    readonly code: GitSourceErrorCode,
    message: string = code
  ) {
    super(message)
    this.name = 'GitSourceError'
  }
}
