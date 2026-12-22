import { win32 as pathWin32 } from 'node:path'
import {
  CLAUDE_INJECTED_CONFIG_DIR_ENV,
  CLAUDE_PROFILE_POINTER_ENV
} from '../../../shared/agent-accounts/claude/claude-profile-routing'
import { addTerminalHandleToWslEnv, addWslEnvKeys } from '../../../shared/shell/wsl/wsl-env'
import type { LocalPtyLaunchPlan } from './local-pty-launch-plan'
import type { PtySpawnOptions } from '../pty/provider-contract'

export function finalizeWindowsLocalPtySpawnEnvironment(args: {
  spawn: PtySpawnOptions
  plan: LocalPtyLaunchPlan
  env: Record<string, string>
}): void {
  const { spawn, plan, env } = args
  if (pathWin32.basename(plan.shellPath).toLowerCase() === 'wsl.exe') {
    if (env.CLAUDE_CONFIG_DIR) {
      // Managed Claude needs the guest config imported through WSLENV.
      addWslEnvKeys(env, ['CLAUDE_CONFIG_DIR'])
    }
    if (env[CLAUDE_PROFILE_POINTER_ENV]) {
      addWslEnvKeys(env, [CLAUDE_PROFILE_POINTER_ENV, CLAUDE_INJECTED_CONFIG_DIR_ENV])
    }
    if (spawn.env?.KITTY_WINDOW_ID !== undefined && env.KITTY_WINDOW_ID !== undefined) {
      addWslEnvKeys(env, ['KITTY_WINDOW_ID/u'])
    }
  }
  addTerminalHandleToWslEnv(env)
}
