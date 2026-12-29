// The only place plugin, catalog and team repository Git may reach a server.
import {
  checkedHostGitConfigArgs,
  pluginGitConfigArgs,
  pluginGitFollowsRedirectsArgs,
  pluginGitResolveUrlArgs
} from '../../../shared/plugins/installation/plugin-git-arguments'
import { gitExecFileAsync } from '../../git/command-runner/git-exec-file'
import type { CheckedPluginGitHost } from './plugin-git-host'
import {
  pluginGitAllowedProtocols,
  pluginGitProcessLimits,
  runPluginGit
} from './plugin-git-process'

export type PluginGitServer = {
  checkedHost: CheckedPluginGitHost
  /** The address or remote name the arguments name. */
  remote: string
  /** Where Git runs: settings can differ per folder, and per branch its HEAD names. */
  cwd: string
  emptyHooksPath: string
}

/** Refuses when Git, run right here and now, would contact anything but the checked address. */
async function assertGitUsesCheckedHost(
  { checkedHost: { url }, remote, cwd }: PluginGitServer,
  config: readonly string[]
): Promise<void> {
  const web = /^https?:$/.test(URL.parse(url)?.protocol ?? '')
  const [used, redirects] = await Promise.all([
    runPluginGit([...config, ...pluginGitResolveUrlArgs(remote)], cwd),
    web ? runPluginGit([...config, ...pluginGitFollowsRedirectsArgs(url)], cwd) : 'false'
  ])
  if (used !== url || redirects !== 'false') {
    throw new Error('Git settings on this computer could send this download to another address')
  }
}

/** Runs one Git command against the server, checked immediately before in the same state. `args` must
 *  not change HEAD, as `clone` does: settings that depend on the branch would then change midway. */
export async function runPluginGitDownload(
  server: PluginGitServer,
  args: readonly string[],
  { signal, stdin }: { signal?: AbortSignal; stdin?: string } = {}
): Promise<string> {
  if (!args.includes(server.remote) || args.includes('clone')) {
    throw new Error('plugin Git may only contact the checked remote')
  }
  const { allowHttp, url } = server.checkedHost
  const config = [
    ...pluginGitConfigArgs(server.emptyHooksPath),
    ...checkedHostGitConfigArgs(allowHttp, url)
  ]
  await assertGitUsesCheckedHost(server, config)
  const { stdout } = await gitExecFileAsync([...config, ...args], {
    cwd: server.cwd,
    ...(stdin !== undefined ? { stdin } : {}),
    env: {
      ...process.env,
      GIT_ALLOW_PROTOCOL: pluginGitAllowedProtocols(undefined, allowHttp)
    },
    ...pluginGitProcessLimits(signal)
  })
  return stdout.trim()
}
