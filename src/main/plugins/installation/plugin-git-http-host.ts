import { externalPluginGitHostMessage } from '../../../shared/plugins/installation/plugin-git-external-host'
import { GitSourceError } from '../../git-sources/git-source-error'
import { resolveInternalGitAddress } from '../../git-sources/git-source-address'

/** Plain HTTP hides neither a login nor the files, so it never leaves the company network. */
export class ExternalPluginGitHostError extends Error {
  constructor(readonly host: string) {
    super(externalPluginGitHostMessage(host))
    this.name = 'ExternalPluginGitHostError'
  }
}

export type CheckedPluginGitHost = { allowHttp: boolean }

/** Checks where an http:// address really leads before Git connects; HTTPS and SSH need no check. */
export async function checkPluginHttpHost(url: string): Promise<CheckedPluginGitHost | undefined> {
  if (URL.parse(url.trim())?.protocol !== 'http:') {
    return undefined
  }
  try {
    await resolveInternalGitAddress(url.trim())
  } catch (error) {
    throw error instanceof GitSourceError && error.code === 'external-address'
      ? new ExternalPluginGitHostError(error.message)
      : error
  }
  return { allowHttp: true }
}
