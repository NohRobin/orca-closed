import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { isInternalModelUrl, type HostAddressLookup } from './internal-model-host'

export type OpenCodeConfigDocument = {
  config: Record<string, unknown>
  /** Reads a `{file:...}` reference as this document's folder resolves it. */
  readReference?: (path: string) => Promise<string | null>
}

export type OpenCodeProviderDecision = {
  /** Providers whose every endpoint is internal, in the order the user declared them. */
  allowed: string[]
  /** Each allowed provider's checked addresses. */
  addresses: Record<string, string[]>
  /** The configured default as `provider/model`, when a document names one. */
  model: string | null
  /** Every other declared provider, with the models it declares. */
  blocked: Record<string, string[]>
  /** A config file enables something outside `allowed`. 2.x lets files outrank the inline config on
   *  this, so the launch must take those models away as well. */
  reopened: boolean
}

type ProviderRule = { resource: string; allow: boolean }

const ENDPOINT_KEYS = ['baseURL', 'baseUrl', 'api', 'url', 'endpoint']
// Referer-style headers and display names carry public URLs without sending anything there.
const NOT_ENDPOINT_KEYS = new Set(['headers', 'name', 'description'])
const POLICY_ACTION = 'provider.use'

function mergeConfig(base: unknown, next: unknown): unknown {
  if (!isRecord(base) || !isRecord(next)) {
    return next
  }
  const merged: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(next)) {
    merged[key] = Object.hasOwn(merged, key) ? mergeConfig(merged[key], value) : value
  }
  return merged
}

async function resolveReferences(
  value: unknown,
  env: Readonly<Record<string, string | undefined>>,
  readReference: OpenCodeConfigDocument['readReference']
): Promise<unknown> {
  if (typeof value === 'string') {
    let text = value
      .replace(/\{env:([^}]+)\}/g, (_, name: string) => env[name.trim()] ?? '')
      .replace(/\$\{([A-Za-z_]\w*)\}/g, (whole, name: string) => env[name] ?? whole)
    for (const [whole, path] of text.matchAll(/\{file:([^}]+)\}/g)) {
      const content = await readReference?.(path!.trim())
      text = text.replace(whole, () => content?.trim() ?? '')
    }
    return text
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => resolveReferences(item, env, readReference)))
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).map(async ([key, item]) => [
      key,
      await resolveReferences(item, env, readReference)
    ])
    return Object.fromEntries(await Promise.all(entries))
  }
  return value
}

function endpointUrls(value: unknown, key = ''): string[] {
  if (NOT_ENDPOINT_KEYS.has(key)) {
    return []
  }
  if (typeof value === 'string') {
    return ENDPOINT_KEYS.includes(key) || /^(https?|wss?):\/\//i.test(value) ? [value] : []
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => endpointUrls(item))
  }
  return isRecord(value)
    ? Object.entries(value).flatMap(([name, item]) => endpointUrls(item, name))
    : []
}

function hasOwnEndpoint(provider: Record<string, unknown>): boolean {
  const { models, ...shared } = provider
  if (endpointUrls(shared).length > 0) {
    return true
  }
  const each = isRecord(models) ? Object.values(models) : []
  return each.length > 0 && each.every((model) => endpointUrls(model).length > 0)
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

function policyRules(policies: unknown): ProviderRule[] {
  return (Array.isArray(policies) ? policies : []).flatMap((rule) =>
    isRecord(rule) && rule.action === POLICY_ACTION && typeof rule.resource === 'string'
      ? [{ resource: rule.resource, allow: rule.effect === 'allow' }]
      : []
  )
}

function providerRules(config: Record<string, unknown>): ProviderRule[] {
  const experimental = isRecord(config.experimental) ? config.experimental.policies : undefined
  return [
    ...(Array.isArray(config.enabled_providers) ? [{ resource: '*', allow: false }] : []),
    ...strings(config.enabled_providers).map((resource) => ({ resource, allow: true })),
    ...strings(config.disabled_providers).map((resource) => ({ resource, allow: false })),
    ...policyRules(experimental),
    ...policyRules(config.policies)
  ]
}

function matchesResource(pattern: string, id: string): boolean {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${source}$`).test(id)
}

/** Decides which declared providers may run. `documents` go from lowest to highest precedence. */
export async function decideOpenCodeProviders(
  documents: readonly OpenCodeConfigDocument[],
  env: Readonly<Record<string, string | undefined>>,
  resolveHost?: HostAddressLookup
): Promise<OpenCodeProviderDecision> {
  let declared: unknown = {}
  const rules: ProviderRule[] = []
  for (const { config, readReference } of documents) {
    rules.push(...providerRules(config))
    // 1.x keeps providers under `provider`, 2.x under `providers`.
    for (const providers of [config.provider, config.providers]) {
      if (isRecord(providers)) {
        declared = mergeConfig(declared, await resolveReferences(providers, env, readReference))
      }
    }
  }
  const decisions = await Promise.all(
    Object.entries(isRecord(declared) ? declared : {}).map(async ([id, provider]) => {
      const internal =
        rules.findLast((rule) => matchesResource(rule.resource, id))?.allow !== false &&
        isRecord(provider) &&
        hasOwnEndpoint(provider) &&
        (
          await Promise.all(
            endpointUrls(provider).map((url) => isInternalModelUrl(url, env, resolveHost))
          )
        ).every(Boolean)
      const models = isRecord(provider) && isRecord(provider.models) ? provider.models : {}
      return { id, internal, models: Object.keys(models), urls: endpointUrls(provider) }
    })
  )
  const allowed = decisions.filter(({ internal }) => internal).map(({ id }) => id)
  const model = documents.findLast(({ config }) => typeof config.model === 'string')?.config.model
  return {
    allowed,
    addresses: Object.fromEntries(
      decisions.filter(({ internal }) => internal).map(({ id, urls }) => [id, urls])
    ),
    model: typeof model === 'string' ? model : null,
    blocked: Object.fromEntries(
      decisions.filter(({ internal }) => !internal).map(({ id, models }) => [id, models])
    ),
    reopened: rules.some(({ resource, allow }) => allow && !allowed.includes(resource))
  }
}

function withoutProviderPolicies(policies: unknown): unknown {
  return Array.isArray(policies)
    ? policies.filter((rule) => !isRecord(rule) || rule.action !== POLICY_ACTION)
    : policies
}

/** The inline config limited to the allowed providers. 1.x takes `enabled_providers` from here over
 *  any file; 2.x only while no file enables something else, hence the disabled models. */
export function limitOpenCodeInlineConfig(
  inline: Record<string, unknown>,
  { allowed, blocked, reopened }: OpenCodeProviderDecision
): string {
  const { experimental, policies } = inline
  const disabled = Object.fromEntries(
    Object.entries(blocked).map(([id, models]) => [
      id,
      { models: Object.fromEntries(models.map((model) => [model, { disabled: true }])) }
    ])
  )
  return JSON.stringify({
    ...inline,
    // 2.x applies policies after enabled_providers, so an inline "allow" would reopen a provider.
    ...(policies === undefined ? {} : { policies: withoutProviderPolicies(policies) }),
    ...(isRecord(experimental) && experimental.policies !== undefined
      ? {
          experimental: {
            ...experimental,
            policies: withoutProviderPolicies(experimental.policies)
          }
        }
      : {}),
    ...(reopened ? { providers: mergeConfig(inline.providers ?? {}, disabled) } : {}),
    enabled_providers: [...allowed]
  })
}
