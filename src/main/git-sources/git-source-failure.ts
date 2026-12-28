import { isGitAccessFailure } from '../../shared/git/remotes/git-access-failure'
import { stripCredentialsFromMessage } from '../../shared/git/remotes/git-remote-error'
import { readGitCommandFailureText } from '../../shared/git/commands/git-command-failure-text'
import { PLUGIN_GIT_DOWNLOAD_TOO_LARGE } from '../plugins/installation/plugin-git-repository'
import { GitSourceError } from './git-source-error'

const DETAIL_LIMIT = 300
const NETWORK_FAILURE =
  /could not resolve host|failed to connect|couldn't connect|connection (refused|timed out|reset)|operation timed out|network is unreachable|no route to host|could not connect|timed out|ssl|certificate/i

/** A Git failure in one of the codes, with no credential left in its text. */
export function gitSourceErrorOf(error: unknown): GitSourceError {
  if (error instanceof GitSourceError) {
    return error
  }
  const text = stripCredentialsFromMessage(readGitCommandFailureText(error)).trim()
  if (text.includes(PLUGIN_GIT_DOWNLOAD_TOO_LARGE)) {
    return new GitSourceError('too-large', PLUGIN_GIT_DOWNLOAD_TOO_LARGE)
  }
  // Git echoes the command it ran before its own lines, which say what went wrong.
  const said = text
    .split(/\r?\n/)
    .filter((line) => /^(fatal|error|remote|ssh):/i.test(line.trim()))
    .join(' ')
  const detail = (said || text).slice(0, DETAIL_LIMIT)
  return new GitSourceError(
    NETWORK_FAILURE.test(text) ? 'network' : isGitAccessFailure(text) ? 'access' : 'failed',
    detail
  )
}
