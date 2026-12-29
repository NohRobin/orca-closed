import { externalPluginGitHostMessage } from '../../../shared/plugins/installation/plugin-git-external-host'
import {
  pluginGitFollowsRedirectsArgs,
  pluginGitResolveUrlArgs
} from '../../../shared/plugins/installation/plugin-git-arguments'
import { GitSourceError } from '../../git-sources/git-source-error'
import { resolveInternalGitAddress } from '../../git-sources/git-source-address'
import { runPluginGit } from './plugin-git-process'

/** Plugins and catalogs come only from the company network, whichever protocol the address names. */
export class ExternalPluginGitHostError extends Error {
  constructor(readonly host: string) {
    super(externalPluginGitHostMessage(host))
    this.name = 'ExternalPluginGitHostError'
  }
}

/** `url` is where the address leads after insteadOf rewrites. */
export type CheckedPluginGitHost = { allowHttp: boolean; url: string }

/** Refuses when Git, run in `cwd` with `config`, would contact anything but the checked address:
 *  settings can differ per folder and per address. */
export async function assertGitUsesCheckedHost(
  remote: string,
  checkedHost: CheckedPluginGitHost,
  config: readonly string[],
  cwd: string
): Promise<void> {
  const { url } = checkedHost
  const web = /^https?:$/.test(URL.parse(url)?.protocol ?? '')
  const [used, redirects] = await Promise.all([
    runPluginGit([...config, ...pluginGitResolveUrlArgs(remote)], cwd),
    web ? runPluginGit([...config, ...pluginGitFollowsRedirectsArgs(url)], cwd) : 'false'
  ])
  if (used !== url || redirects !== 'false') {
    throw new Error('Git settings on this computer could send this download to another address')
  }
}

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
