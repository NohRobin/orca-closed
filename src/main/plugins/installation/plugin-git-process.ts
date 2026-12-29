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

/** What every plugin Git process runs under, on this computer or against a server. */
export function pluginGitProcessLimits(signal?: AbortSignal) {
  return {
    timeout: PLUGIN_GIT_TIMEOUT_MS,
    signal: signal ? AbortSignal.any([signal, pluginGitShutdown.signal]) : pluginGitShutdown.signal,
    // Why: abort must stop remote-https and index-pack too, and settle only once they exit.
    terminationBarrier: true
  }
}

/** Stops every running and later plugin Git call so no clone outlives the app. */
export function abortPluginGitForShutdown(): void {
  pluginGitShutdown.abort()
}

/** Runs system Git on what is already here: offline, so nothing it does can reach a server, a lazy
 *  fetch included. Downloads go through `runPluginGitDownload`. */
export async function runPluginGit(args: string[], cwd: string): Promise<string> {
  const { stdout } = await gitExecFileAsync(args, {
    cwd,
    env: offlineGitEnv(),
    ...pluginGitProcessLimits()
  })
  return stdout.trim()
}
