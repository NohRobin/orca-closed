import { isGitAccessFailure } from '../../shared/git/remotes/git-access-failure'
import { stripCredentialsFromMessage } from '../../shared/git/remotes/git-remote-error'
import { readGitCommandFailureText } from '../../shared/git/commands/git-command-failure-text'
import { PLUGIN_GIT_DOWNLOAD_TOO_LARGE } from '../plugins/installation/plugin-git-repository'
import { GitSourceError } from './git-source-error'

const DETAIL_LIMIT = 300
// Gitea answers this, not "not found", to someone who could create the wiki's first page.
const NO_WIKI = /wiki doesn't exist/i
// Without a HEAD the repository is empty; no name was given that could be wrong.
const NO_REF = /remote branch .* not found|couldn't find remote ref (?!HEAD\b)/i
const NETWORK_FAILURE =
  /could not resolve host|failed to connect|couldn't connect|connection (refused|timed out|reset)|operation (?:timed out|too slow)|network is unreachable|no route to host|could not connect|timed out|early eof|transfer closed|unexpected disconnect|empty reply from server|ssl|certificate/i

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
  const lines = text.split(/\r?\n/).map((line) => line.trim())
  const said = [...new Set(lines)]
    .filter((line) => /^(fatal|error|remote|ssh):/i.test(line))
    .join(' ')
  const detail = (said || text).slice(0, DETAIL_LIMIT)
  return new GitSourceError(
    NO_REF.test(text)
      ? 'ref-missing'
      : NETWORK_FAILURE.test(text)
        ? 'network'
        : NO_WIKI.test(text) || isGitAccessFailure(text)
          ? 'access'
          : 'failed',
    detail
  )
}
