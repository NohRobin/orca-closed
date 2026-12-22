import { getClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { claudeRoutedHomeAsync } from '../../../claude-accounts/profiles/routing/claude-profile-routed-home'
import { resolveAbsoluteDirOverride } from '../../../../shared/file-access/absolute-dir-override'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Share account-home resolution between create pins and recordless catalog fingerprints or pickers show another account's models.

export type StructuredClaudeAccountHomeDeps = {
  launchEnv: NodeJS.ProcessEnv
  wslDistro: string | null
  /** `identity` names the selected account before its folder exists; the default checks availability. */
  purpose?: 'identity'
  getClaudeConfigDirectory: (
    target: { runtime: 'host' } | { runtime: 'wsl'; wslDistro: string }
  ) => string | null | undefined
}

export async function resolveStructuredClaudeAccountHomePath(
  deps: StructuredClaudeAccountHomeDeps
): Promise<string> {
  // Why only an account: System default keeps the launch-env and configured homes below.
  const router = deps.wslDistro ? undefined : getClaudeProfileRouter()
  const accountHome = router
    ? await claudeRoutedHomeAsync(router, deps.purpose === 'identity' ? 'identity' : 'checked')
    : null
  if (accountHome) {
    return accountHome
  }
  return (
    deps.launchEnv.CLAUDE_CONFIG_DIR?.trim() ||
    deps
      .getClaudeConfigDirectory(
        deps.wslDistro ? { runtime: 'wsl', wslDistro: deps.wslDistro } : { runtime: 'host' }
      )
      ?.trim() ||
    join(homedir(), '.claude')
  )
}

/** Account home from the launch overlay over the runtime env, then the user-home default. */
export function resolveStructuredEnvAccountHomePath(input: {
  launchEnv: NodeJS.ProcessEnv
  variable: string
  /** `env` has the runtime env as its prototype: spreading it or Object.keys drops host values. */
  defaultPath: (homePath: string, env: NodeJS.ProcessEnv) => string
  homePath?: string
}): string {
  const env: NodeJS.ProcessEnv = Object.assign(Object.create(process.env), input.launchEnv)
  return resolveAbsoluteDirOverride(
    env[input.variable],
    input.defaultPath(input.homePath ?? homedir(), env)
  )
}
