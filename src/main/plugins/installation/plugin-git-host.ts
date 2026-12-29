import { externalPluginGitHostMessage } from '../../../shared/plugins/installation/plugin-git-external-host'
import { GitSourceError } from '../../git-sources/git-source-error'
import { resolveInternalGitAddress } from '../../git-sources/git-source-address'

/** Plugins and catalogs come only from the company network, whichever protocol the address names. */
export class ExternalPluginGitHostError extends Error {
  constructor(readonly host: string) {
    super(externalPluginGitHostMessage(host))
    this.name = 'ExternalPluginGitHostError'
  }
}

/** `url` is where the address leads after insteadOf rewrites. */
export type CheckedPluginGitHost = { allowHttp: boolean; url: string }

/** Checks where an address really leads, insteadOf rewrites included, before Git connects. Plain
 *  HTTP stays allowed only for an address that says so itself. */
export async function checkPluginGitHost(url: string): Promise<CheckedPluginGitHost> {
  const address = url.trim()
  let resolved: string
  try {
    resolved = await resolveInternalGitAddress(address)
  } catch (error) {
    throw error instanceof GitSourceError && error.code === 'external-address'
      ? new ExternalPluginGitHostError(error.message)
      : error
  }
  return { allowHttp: URL.parse(address)?.protocol === 'http:', url: resolved }
}
