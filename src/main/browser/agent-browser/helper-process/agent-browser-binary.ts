import { platform, arch } from 'node:os'
import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { agentBrowserDependencyBinaryPath } from '../../../../shared/remote-runtime/orcad-distribution/orcad-agent-browser-name'
import { getAgentBrowserBinaryName } from '../../agent-browser-binary-name'

export function agentBrowserNativeName(): string {
  return getAgentBrowserBinaryName(platform(), arch())
}

/** Where Orca ships its helper, in the order to try. */
export function agentBrowserBinaryCandidates(): string[] {
  // resourcesPath preserves the case-sensitive macOS Resources path.
  const bundledResourcesPath =
    process.resourcesPath ??
    (process.platform === 'darwin'
      ? join(app.getPath('exe'), '..', '..', 'Resources')
      : join(app.getPath('exe'), '..', 'resources'))
  return [
    join(bundledResourcesPath, agentBrowserNativeName()),
    // Bundling makes __dirname unreliable for locating development dependencies.
    join(app.getAppPath(), ...agentBrowserDependencyBinaryPath(process.platform, arch()))
  ]
}

export function resolveAgentBrowserBinary(): string {
  return agentBrowserBinaryCandidates().find((path) => existsSync(path)) ?? 'agent-browser'
}
