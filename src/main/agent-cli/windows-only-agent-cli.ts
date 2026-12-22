// Kept apart from ./command, which many tests mock whole, so error paths always see these.
/** procfs takes no new entries, so nothing ever exists here. */
export const WINDOWS_ONLY_AGENT_CLI_DIR = '/proc/orca-agent-cli-installed-only-on-windows'

export function isWindowsOnlyAgentCommand(command: string): boolean {
  return command.startsWith(`${WINDOWS_ONLY_AGENT_CLI_DIR}/`)
}

/** What sign-in and status surfaces say when the only copy is the Windows one; null otherwise. */
export function windowsOnlyCliMessage(command: string, agent: string): string | null {
  return isWindowsOnlyAgentCommand(command)
    ? `${agent} is installed only on Windows, not in this WSL distro. Install it inside the distro.`
    : null
}

export function isSpawnEnoent(error: Error): boolean {
  return 'code' in error && error.code === 'ENOENT'
}
