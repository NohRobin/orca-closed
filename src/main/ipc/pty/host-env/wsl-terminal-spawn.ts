import { isWslShellName } from '../../../../shared/shell/launch/local-windows-terminal-runtime'
import { parseWslPath } from '../../../wsl/filesystem/unc-path-access'
import type { ClaudeAccountSelectionTarget } from '../../../claude-accounts/selection/runtime-selection'

export type PtyLaunchTarget = ClaudeAccountSelectionTarget & { runtime: 'host' | 'wsl' }

/** A local terminal that runs in WSL: a WSL shell, or a folder under `\\wsl.localhost\…`. */
export function isWslTerminalSpawn(
  shellPath: string | undefined,
  cwd: string | null | undefined
): boolean {
  return isWslShellName(shellPath) || (typeof cwd === 'string' && parseWslPath(cwd) !== null)
}

/** Where this spawn's account credentials are read: the host, or the WSL distro it runs in. */
export function getPtyLaunchTarget(
  shellPath: string | undefined,
  cwd: string | undefined,
  wslDistro?: string | null
): PtyLaunchTarget {
  const wslPath = typeof cwd === 'string' ? parseWslPath(cwd) : null
  if (isWslShellName(shellPath) || wslPath) {
    return { runtime: 'wsl', wslDistro: wslPath?.distro ?? wslDistro ?? null }
  }
  return { runtime: 'host' }
}
