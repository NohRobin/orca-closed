import { readEnvironmentVariable } from '../../shell/launch/environment-overlay'

export const CLAUDE_OUTBOUND_GUARD_ENV = {
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_TELEMETRY: '1',
  DISABLE_ERROR_REPORTING: '1',
  DISABLE_AUTOUPDATER: '1'
} as const

export const OPENCODE_OUTBOUND_GUARD_ENV = {
  OPENCODE_DISABLE_AUTOUPDATE: '1',
  OPENCODE_DISABLE_MODELS_FETCH: '1',
  // Hosted free models need no sign-in, so OpenCode would start on one by itself.
  OPENCODE_DISABLE_FREE_MODELS: '1'
} as const

export const CLAUDE_OUTBOUND_GUARD_ENV_KEYS = Object.keys(
  CLAUDE_OUTBOUND_GUARD_ENV
) as readonly (keyof typeof CLAUDE_OUTBOUND_GUARD_ENV)[]

export const OPENCODE_OUTBOUND_GUARD_ENV_KEYS = Object.keys(
  OPENCODE_OUTBOUND_GUARD_ENV
) as readonly (keyof typeof OPENCODE_OUTBOUND_GUARD_ENV)[]

export const ALL_AGENT_OUTBOUND_GUARD_ENV_KEYS = [
  ...CLAUDE_OUTBOUND_GUARD_ENV_KEYS,
  ...OPENCODE_OUTBOUND_GUARD_ENV_KEYS
] as const

export type OutboundGuardEnvOptions = {
  inheritedEnv?: Readonly<Record<string, string | undefined>>
  platform?: NodeJS.Platform
}

function hasNonEmptyValue(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0
}

/** True when ANTHROPIC_BASE_URL is configured to a non-empty endpoint. */
export function hasAnthropicBaseUrl(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform = process.platform
): boolean {
  return hasNonEmptyValue(readEnvironmentVariable(env, 'ANTHROPIC_BASE_URL', platform))
}

export function agentOutboundGuardDefaults(
  agent: string | null | undefined
): Readonly<Record<string, string>> | null {
  if (agent === 'claude') {
    return CLAUDE_OUTBOUND_GUARD_ENV
  }
  if (agent === 'opencode' || agent === 'opencode2') {
    return OPENCODE_OUTBOUND_GUARD_ENV
  }
  return null
}

/** Mutates `env` to inject default values for keys that are unset or empty. */
export function applyDefaultEnvironmentVariables(
  env: Record<string, string>,
  defaults: Readonly<Record<string, string>>,
  options: OutboundGuardEnvOptions = {}
): Record<string, string> {
  const platform = options.platform ?? process.platform
  for (const [key, defaultValue] of Object.entries(defaults)) {
    const explicit = readEnvironmentVariable(env, key, platform)
    const effective =
      explicit !== undefined
        ? explicit
        : options.inheritedEnv
          ? readEnvironmentVariable(options.inheritedEnv, key, platform)
          : undefined
    if (hasNonEmptyValue(effective)) {
      continue
    }
    if (platform === 'win32') {
      const upper = key.toUpperCase()
      for (const existing of Object.keys(env)) {
        if (existing !== key && existing.toUpperCase() === upper) {
          delete env[existing]
        }
      }
    }
    env[key] = defaultValue
  }
  return env
}

/** Non-mutating counterpart that preserves explicit non-empty values. */
export function withDefaultEnvironmentVariables(
  env: Readonly<Record<string, string | undefined>>,
  defaults: Readonly<Record<string, string>>,
  options: OutboundGuardEnvOptions = {}
): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) {
      next[key] = value
    }
  }
  return applyDefaultEnvironmentVariables(next, defaults, options)
}

export function applyClaudeOutboundGuardEnv(
  env: Record<string, string>,
  options?: OutboundGuardEnvOptions
): Record<string, string> {
  return applyDefaultEnvironmentVariables(env, CLAUDE_OUTBOUND_GUARD_ENV, options)
}

export function withClaudeOutboundGuardEnv(
  env: Readonly<Record<string, string | undefined>>,
  options?: OutboundGuardEnvOptions
): Record<string, string> {
  return withDefaultEnvironmentVariables(env, CLAUDE_OUTBOUND_GUARD_ENV, options)
}

export function applyOpenCodeOutboundGuardEnv(
  env: Record<string, string>,
  options?: OutboundGuardEnvOptions
): Record<string, string> {
  return applyDefaultEnvironmentVariables(env, OPENCODE_OUTBOUND_GUARD_ENV, options)
}

export function withOpenCodeOutboundGuardEnv(
  env: Readonly<Record<string, string | undefined>>,
  options?: OutboundGuardEnvOptions
): Record<string, string> {
  return withDefaultEnvironmentVariables(env, OPENCODE_OUTBOUND_GUARD_ENV, options)
}

export function applyAgentOutboundGuardEnv(
  env: Record<string, string>,
  agent: string | null | undefined,
  options?: OutboundGuardEnvOptions
): Record<string, string> {
  const defaults = agentOutboundGuardDefaults(agent)
  return defaults ? applyDefaultEnvironmentVariables(env, defaults, options) : env
}

export function withAgentOutboundGuardEnv(
  env: Readonly<Record<string, string | undefined>>,
  agent: string | null | undefined,
  options?: OutboundGuardEnvOptions
): Record<string, string> {
  const defaults = agentOutboundGuardDefaults(agent)
  if (!defaults) {
    const next: Record<string, string> = {}
    for (const [key, value] of Object.entries(env)) {
      if (value !== undefined) {
        next[key] = value
      }
    }
    return next
  }
  return withDefaultEnvironmentVariables(env, defaults, options)
}

/** POSIX shell `KEY="${KEY:-VALUE}"` assignments that preserve non-empty inherited values. */
export function posixShellDefaultEnvAssignments(
  defaults: Readonly<Record<string, string>>,
  skipKeys?: ReadonlySet<string>
): string[] {
  return Object.entries(defaults)
    .filter(([key]) => !skipKeys?.has(key))
    .map(([key, value]) => `${key}="\${${key}:-${value}}"`)
}
