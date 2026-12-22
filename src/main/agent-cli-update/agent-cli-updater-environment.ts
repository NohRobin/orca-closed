import type { AgentCliUpdateAgent } from '../../shared/agent-launch/installation/agent-cli-update'

/**
 * Codex's updater sees the home its binary is in; a chat's can be another (#16512).
 *
 * On Windows, System32 also comes first on its PATH. Its install.ps1 calls `tar` with drive paths;
 * Git for Windows' GNU tar, often earlier on PATH, reads `C:\...` as a remote host and the update
 * fails. Other updaters keep their PATH: System32's bash.exe would shadow Git's bash.
 */
export async function agentCliUpdaterEnvironment(
  _agent: AgentCliUpdateAgent,
  cli: { env: Record<string, string>; realPath: string },
  _platform: NodeJS.Platform = process.platform
): Promise<Record<string, string>> {
  return cli.env
}
