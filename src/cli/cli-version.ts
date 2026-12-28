import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Node-mode CLI code cannot read the package metadata inside app.asar.
declare const __ORCA_CLI_VERSION__: string | undefined

function readPackageField(runtimeDir: string, field: 'version' | 'releaseVersion'): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(runtimeDir, '..', 'package.json'), 'utf8'))
    const value: unknown =
      parsed && typeof parsed === 'object' ? Reflect.get(parsed, field) : undefined
    return typeof value === 'string' && value.length > 0 ? value : null
  } catch {
    return null
  }
}

/** Plain semver for compatibility checks. */
export function readOrcaCliVersion(runtimeDir = __dirname): string | null {
  const version = readPackageField(runtimeDir, 'version')
  if (version) {
    return version
  }
  // Standalone AOT builds embed the version at compile time when no sibling package.json exists.
  return typeof __ORCA_CLI_VERSION__ === 'string' && __ORCA_CLI_VERSION__.length > 0
    ? __ORCA_CLI_VERSION__
    : null
}

/** What `orca --version` prints. */
export function readOrcaCliReleaseVersion(runtimeDir = __dirname): string | null {
  return readPackageField(runtimeDir, 'releaseVersion') ?? readOrcaCliVersion(runtimeDir)
}
