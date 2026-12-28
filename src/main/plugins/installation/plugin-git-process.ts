import { gitExecFileAsync, gitExecFileAsyncBuffer } from '../../git/command-runner/git-exec-file'
import { offlineGitEnv } from '../../git/command-runner/git-environment/git-process-env'
import type { PluginGitBytesRunner } from './plugin-git-tree'

const PLUGIN_GIT_TIMEOUT_MS = 120_000

export const gitProcessBytes: PluginGitBytesRunner = async (args, options) =>
  (
    await gitExecFileAsyncBuffer(args, {
      cwd: options.cwd,
      // Why offline: a blob a blobless repository lacks must fail, not lazily fetch past the download cap.
      env: offlineGitEnv(),
      timeout: options.timeoutMs,
      maxBuffer: options.maxBytes,
      ...(options.stdin !== undefined ? { stdin: options.stdin } : {})
    })
  ).stdout

/** Overrides any user `protocol.<helper>.allow`, so an insteadOf rewrite cannot reach a custom
 *  git-remote-* helper; a stricter inherited allowlist still narrows it. */
export function pluginGitAllowedProtocols(
  inherited = process.env.GIT_ALLOW_PROTOCOL,
  allowHttp = false
): string {
  const allowed = ['https', 'ssh', ...(allowHttp ? ['http'] : [])]
  if (inherited === undefined) {
    return allowed.join(':')
  }
  const narrowed = new Set(inherited.split(':'))
  // An empty list allows no transport, matching Git's reading of an empty variable.
  return allowed.filter((name) => narrowed.has(name)).join(':')
}

const pluginGitShutdown = new AbortController()

/** Stops every running and later plugin Git call so no clone outlives the app. */
export function abortPluginGitForShutdown(): void {
  pluginGitShutdown.abort()
}

/** Runs system Git with argv-only invocation so credential helpers and SSH
 * remotes work without exposing an executable remote-helper surface. */
export async function runPluginGit(
  args: string[],
  cwd: string,
  signal?: AbortSignal,
  stdin?: string,
  allowHttp = false
): Promise<string> {
  const { stdout } = await gitExecFileAsync(args, {
    cwd,
    ...(stdin !== undefined ? { stdin } : {}),
    env: {
      ...process.env,
      GIT_ALLOW_PROTOCOL: pluginGitAllowedProtocols(undefined, allowHttp)
    },
    timeout: PLUGIN_GIT_TIMEOUT_MS,
    signal: signal ? AbortSignal.any([signal, pluginGitShutdown.signal]) : pluginGitShutdown.signal,
    // Why: abort must stop remote-https and index-pack too, and settle only once they exit.
    terminationBarrier: true
  })
  return stdout.trim()
}
