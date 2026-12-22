import { join } from 'node:path'
import { hasConfiguredAnthropicBaseUrl } from '../configuration/claude-anthropic-base-url'
import { claudeLoginRenewalDue } from '../../claude-accounts/runtime-auth/claude-login-renewal-due'
import { AgentModelCatalogListingStoppedError } from '../../native-chat/agent-model-catalog/agent-model-catalog-failures'
import { agentModelCatalogInputStamp } from '../../native-chat/agent-model-catalog/agent-model-catalog-input-stamp'

/** Skip background Claude listings without ANTHROPIC_BASE_URL or while login renewal is due. */
export async function assertClaudeListingAllowed(
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal,
  configDir?: string
): Promise<void> {
  if (!(await hasConfiguredAnthropicBaseUrl(env, { platform: process.platform, configDir }))) {
    throw new AgentModelCatalogListingStoppedError(
      'Claude catalog probe skipped without ANTHROPIC_BASE_URL'
    )
  }
  if (await claudeLoginRenewalDue(env, undefined, signal)) {
    throw new AgentModelCatalogListingStoppedError('Claude login renewal is due')
  }
}

export async function claudeModelCatalogInputStamp(
  input: Pick<
    Parameters<typeof agentModelCatalogInputStamp>[0],
    'command' | 'prefixArgs' | 'cwd' | 'env'
  > & {
    configDir: string
    settings: string | null | undefined
  }
): Promise<string | undefined> {
  const settings = input.settings === undefined ? [] : [input.settings]
  const prefix = input.prefixArgs ?? []
  for (const [index, arg] of prefix.entries()) {
    if (arg === '--settings') {
      settings.push(prefix[index + 1] ?? null)
    } else if (arg.startsWith('--settings=')) {
      settings.push(arg.slice('--settings='.length))
    }
  }
  // Inline settings are already captured by the invocation identity. File contents can change separately.
  if (
    settings.some((value) => {
      const text = value?.trim() ?? ''
      return !text.startsWith('{') || !text.endsWith('}')
    })
  ) {
    return undefined
  }
  return agentModelCatalogInputStamp({
    ...input,
    configFiles: [
      join(input.configDir, 'settings.json'),
      // Gateway model discovery lists from this cache, which Claude Code rewrites on its own.
      join(input.configDir, 'cache', 'gateway-models.json')
    ],
    credentialFiles: [join(input.configDir, '.credentials.json')]
  })
}
