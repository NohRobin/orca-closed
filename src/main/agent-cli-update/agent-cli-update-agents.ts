// How each agent's own CLI reports its version, where its releases are published, and how it updates.

import type { AgentCliUpdateAgent } from '../../shared/agent-launch/installation/agent-cli-update'
import {
  compareAppVersions,
  parseCliVersion
} from '../../shared/app-lifecycle/identity/app-version'
import {
  deliveringKeg,
  homebrewReleaseSource,
  homebrewUpgradeCommand,
  type HomebrewDelivery
} from './agent-cli-homebrew-install'
import type { AgentCliReleaseSource } from './agent-cli-latest-release'
import { SILENT_DOWNLOAD_UPDATER_MAX_MS, UPDATER_MAX_MS } from './agent-cli-updater-process'

/** Runs `args` on the found CLI, or names a command the user runs themselves; a bare http(s) URL as `command` names a page to open. */
export type AgentCliUpdatePlan =
  | { runnable: true; args: readonly string[] }
  | { runnable: false; command: string; message?: string }

type AgentCliUpdateDefinition = {
  parseVersion?: typeof parseCliVersion
  /** Its launcher runs a newer copy from elsewhere, so an unchanged file doesn't mean an unchanged version. */
  updatesOutsideLauncher?: true
  /** It runs the newest copy its updater writes to a user-owned cache, so a read-only install doesn't block it. */
  updatesPackageCache?: true
  /** Its majors are separate products, so one isn't replaced by another unasked. */
  staysOnMajor?: true
  /** Its installer replaces an older product, which a package manager goes on offering. */
  installerReplacesOlder?: true
  /** Its own updater downloads without printing progress, so going quiet doesn't mean it waits on a prompt. */
  silentDownload?: true
  latest: (
    installed: string,
    realPath: string,
    env?: Readonly<Record<string, string>>
  ) => AgentCliReleaseSource
  plan: (installed: string, realPath: string) => AgentCliUpdatePlan
}

const npm = (pkg: string): AgentCliReleaseSource => ({ kind: 'npm', package: pkg })


// One declaration picks a keg's release feed and its plan, so `brew upgrade` is never paired with another feed.
function viaHomebrew(
  delivery: HomebrewDelivery,
  definition: AgentCliUpdateDefinition
): AgentCliUpdateDefinition {
  return {
    ...definition,
    latest: (installed, realPath, env) => {
      const keg = deliveringKeg(delivery, installed, realPath)
      return keg ? homebrewReleaseSource(keg) : definition.latest(installed, realPath, env)
    },
    plan: (installed, realPath) => {
      const keg = deliveringKeg(delivery, installed, realPath)
      return keg && !delivery.ownUpdateRunsBrew?.(realPath)
        ? { runnable: false, command: homebrewUpgradeCommand(keg) }
        : definition.plan(installed, realPath)
    }
  }
}

// `claude-code` follows Claude's stable channel and `claude-code@latest` its latest one.
const CLAUDE_HOMEBREW: HomebrewDelivery = { casks: ['claude-code', 'claude-code@latest'] }

export function claudeHomebrewCask(realPath: string): string | null {
  return deliveringKeg(CLAUDE_HOMEBREW, '', realPath)?.keg ?? null
}

// The CLI's own update only prints the package manager's command for an install it owns.
const packageManagerPlan = (command: string | null): AgentCliUpdatePlan | null =>
  command ? { runnable: false, command } : null

// `claude update` only names the winget command for this install.
function claudeUpdatePlan(_installed: string, realPath: string): AgentCliUpdatePlan {
  return /Microsoft[/\\]WinGet[/\\]Packages[/\\]Anthropic\.ClaudeCode_/i.test(realPath)
    ? { runnable: false, command: 'winget upgrade Anthropic.ClaudeCode' }
    : { runnable: true, args: ['update'] }
}



// Volta runs the copy it installed: its Windows shims are .cmd scripts in its bin folder, its other
// shims link to volta-shim. The CLI's own update changes npm's copy instead, or refuses.
function voltaInstallCommand(pkg: string, realPath: string): string | null {
  return /[/\\]volta[/\\]bin[/\\][^/\\]+\.cmd$|(?:^|[/\\])volta-shim(?:\.exe)?$/i.test(realPath)
    ? `volta install ${pkg}@latest`
    : null
}

// `opencode upgrade` stays on the installed major: 1.x ships as opencode-ai, 2.x as @opencode/cli.
const opencodePackage = (installed: string): string =>
  compareAppVersions(installed, '2.0.0') >= 0 ? '@opencode/cli' : 'opencode-ai'

export function isNpmInstall(realPath: string): boolean {
  return /[/\\]node_modules[/\\]/.test(realPath)
}


// Other self-updates follow how the CLI was installed (native, npm, bun, Homebrew), and a
// package manager behind the release is caught by the version read after it.
const AGENT_CLI_UPDATE_DEFINITIONS: Record<AgentCliUpdateAgent, AgentCliUpdateDefinition> = {
  claude: viaHomebrew(CLAUDE_HOMEBREW, {
    // Over an npm install `claude update` installs npm's tag for the channel, which can lag Claude's own release.
    latest: (_installed, realPath) =>
      isNpmInstall(realPath) ? { kind: 'claude-npm' } : { kind: 'claude' },
    plan: claudeUpdatePlan
  }),
  // `opencode upgrade` runs brew for Homebrew Core's formula (OpenCode 2); a 1.x keg of that name is the tap's and follows npm.
  opencode: viaHomebrew(
    { formulae: ['opencode'], since: '2.0.0', ownUpdateRunsBrew: () => true },
    {
      staysOnMajor: true,
      latest: (installed) => npm(opencodePackage(installed)),
      plan: (installed, realPath) =>
        packageManagerPlan(voltaInstallCommand(opencodePackage(installed), realPath)) ?? {
          runnable: true,
          args: ['upgrade']
        }
    }
  ),
  opencode2: {
    latest: () => npm('@opencode/cli'),
    plan: (_installed, realPath) =>
      packageManagerPlan(voltaInstallCommand('@opencode/cli', realPath)) ?? {
        runnable: true,
        args: ['upgrade']
      }
  },
}

export function agentCliUpdateDefinition(agent: AgentCliUpdateAgent): AgentCliUpdateDefinition {
  return AGENT_CLI_UPDATE_DEFINITIONS[agent]
}

export function agentCliUpdaterLimits(
  agent: AgentCliUpdateAgent,
  realPath: string
): { idleStop: boolean; timeoutMs: number } {
  const { silentDownload } = AGENT_CLI_UPDATE_DEFINITIONS[agent]
  // npm prints nothing while it downloads, and its install can outlast the idle stop; killing it
  // mid-install leaves the CLI it replaced without the binary it needs.
  return {
    idleStop: !silentDownload && !isNpmInstall(realPath),
    timeoutMs: silentDownload ? SILENT_DOWNLOAD_UPDATER_MAX_MS : UPDATER_MAX_MS
  }
}
