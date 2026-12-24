import { ORCA_CLAUDE_MODEL_URL_ENV } from './claude-model-endpoint-env'

/** The guarded inline config again, so shell wrappers can restore it after a profile replaces it. */
export const ORCA_OPENCODE_CONFIG_CONTENT_ENV = 'ORCA_OPENCODE_CONFIG_CONTENT'

const RESTORED = [
  ['OPENCODE_CONFIG_CONTENT', ORCA_OPENCODE_CONFIG_CONTENT_ENV],
  ['ANTHROPIC_BASE_URL', ORCA_CLAUDE_MODEL_URL_ENV]
] as const

export const AGENT_GUARD_POSIX_RESTORE = RESTORED.map(
  ([name, source]) => `[[ -n "\${${source}:-}" ]] && export ${name}="\${${source}}"`
).join('\n')

export const AGENT_GUARD_POWERSHELL_RESTORE = RESTORED.map(
  ([name, source]) => `if ($env:${source}) { $env:${name} = $env:${source} }`
).join('\n')
