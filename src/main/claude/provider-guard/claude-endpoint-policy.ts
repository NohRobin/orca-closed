import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { CLAUDE_OUTBOUND_GUARD_ENV_KEYS } from '../../../shared/agent-launch/environment/agent-outbound-guard-env'
import {
  CLAUDE_BLOCKED_MODEL_URL,
  CLAUDE_INTERNAL_MODEL_TOKEN
} from '../../../shared/agent-launch/environment/claude-model-endpoint-env'
import { isAuthLikeCustomHeaders } from '../../claude-accounts/runtime-auth/environment'
import {
  INTERNAL_MODEL_HOSTS_ENV,
  isInternalModelUrl,
  type HostAddressLookup
} from '../../opencode/provider-guard/internal-model-host'

/** One source of Claude Code's environment; `file` is a settings file, which Claude applies itself. */
export type ClaudeEnvLayer = {
  source: 'launch' | 'startup' | 'file'
  env: Readonly<Record<string, string | undefined>>
  /** The file names a key or a key helper outside `env`. */
  signsIn?: boolean
}

/** Each sends requests to its own cloud address even when ANTHROPIC_BASE_URL is internal. */
const CLOUD_PROVIDERS = [
  ['BEDROCK', 'BEDROCK'],
  ['VERTEX', 'VERTEX'],
  ['FOUNDRY', 'FOUNDRY'],
  ['MANTLE', 'BEDROCK_MANTLE'],
  ['ANTHROPIC_AWS', 'AWS'],
  ['ANTHROPIC_GOOGLE_CLOUD', 'GOOGLE_CLOUD']
].map(([name, url]) => ({
  use: `CLAUDE_CODE_USE_${name}`,
  baseUrl: `ANTHROPIC_${url}_BASE_URL`,
  skipAuth: `CLAUDE_CODE_SKIP_${name}_AUTH`
}))

const TELEMETRY_ENDPOINTS = ['', 'METRICS_', 'LOGS_', 'TRACES_'].map(
  (signal) => `OTEL_EXPORTER_OTLP_${signal}ENDPOINT`
)

const CREDENTIALS = ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']

export const CLAUDE_ENDPOINT_ENV_KEYS = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_ENABLE_TELEMETRY',
  INTERNAL_MODEL_HOSTS_ENV,
  ...CREDENTIALS,
  ...TELEMETRY_ENDPOINTS,
  ...CLOUD_PROVIDERS.flatMap(({ use, baseUrl, skipAuth }) => [use, baseUrl, skipAuth])
]

const isOn = (value: string | undefined): boolean =>
  !/^(?:|0|false|no|off)$/i.test(value?.trim() ?? '')

/** What to add to Claude's own environment so every request stays internal, or null when no
 *  addition can promise that. Layers run from lowest to highest precedence. */
export async function decideClaudeEndpoint(
  layers: readonly ClaudeEnvLayer[],
  options: { platform?: NodeJS.Platform; resolveHost?: HostAddressLookup } = {}
): Promise<Record<string, string> | null> {
  const platform = options.platform ?? process.platform
  const read = (name: string, from = layers): string[] =>
    from.flatMap(({ env }) => readEnvironmentVariable(env, name, platform) ?? [])
  const last = (name: string): string => read(name).at(-1)?.trim() ?? ''
  // A project's own settings file must not vouch for the address it names.
  const vouched = {
    [INTERNAL_MODEL_HOSTS_ENV]: read(
      INTERNAL_MODEL_HOSTS_ENV,
      layers.filter(({ source }) => source !== 'file')
    ).at(-1)
  }
  const allInternal = async (urls: readonly string[]): Promise<boolean> =>
    (
      await Promise.all(
        [...new Set(urls)].map(
          async (url) =>
            url !== CLAUDE_BLOCKED_MODEL_URL &&
            (await isInternalModelUrl(url, vouched, options.resolveHost))
        )
      )
    ).every(Boolean)

  // Claude calls the address of each lower layer before it applies the next, and only the launch
  // environment can be replaced here.
  const settled = layers.filter(({ source }) => source !== 'launch')
  const url = last('ANTHROPIC_BASE_URL')
  if (!(await allInternal([url, ...read('ANTHROPIC_BASE_URL', settled)]))) {
    return null
  }
  for (const { use, baseUrl, skipAuth } of CLOUD_PROVIDERS) {
    if (
      read(use).some(isOn) &&
      !(isOn(last(skipAuth)) && (await allInternal([last(baseUrl), ...read(baseUrl)])))
    ) {
      return null
    }
  }
  if (
    read('CLAUDE_CODE_ENABLE_TELEMETRY').some(isOn) &&
    !(await allInternal(TELEMETRY_ENDPOINTS.flatMap((name) => read(name)).filter(Boolean)))
  ) {
    return null
  }
  // An empty value reopens Claude's usage, account and update requests.
  if (
    CLAUDE_OUTBOUND_GUARD_ENV_KEYS.some((key) => read(key, settled).some((value) => !value.trim()))
  ) {
    return null
  }
  return { ANTHROPIC_BASE_URL: url, ...claudeStandInToken(layers, platform) }
}

/** Without a key when it starts, Claude looks a stored external sign-in's account up outside, and
 *  sends that sign-in to the server. A stand-in stops both; a token in a settings file replaces it. */
export function claudeStandInToken(
  layers: readonly ClaudeEnvLayer[],
  platform: NodeJS.Platform = process.platform
): { ANTHROPIC_AUTH_TOKEN?: string } {
  const last = (name: string, from = layers): string | undefined =>
    from
      .flatMap(({ env }) => readEnvironmentVariable(env, name, platform) ?? [])
      .at(-1)
      ?.trim()
  const started = layers.filter(({ source }) => source !== 'file')
  const signedIn =
    layers.some(({ signsIn }) => signsIn) ||
    CREDENTIALS.some((name) => last(name, started)) ||
    isAuthLikeCustomHeaders(last('ANTHROPIC_CUSTOM_HEADERS')) ||
    (!last('ANTHROPIC_AUTH_TOKEN') && CREDENTIALS.some((name) => last(name)))
  return signedIn ? {} : { ANTHROPIC_AUTH_TOKEN: CLAUDE_INTERNAL_MODEL_TOKEN }
}
