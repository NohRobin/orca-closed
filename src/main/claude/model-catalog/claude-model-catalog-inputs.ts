import { join } from 'node:path'
import { guardClaudeEndpoint } from '../provider-guard/claude-endpoint-guard'
import { claudeLoginRenewalDue } from '../../claude-accounts/runtime-auth/claude-login-renewal-due'
import { AgentModelCatalogListingStoppedError } from '../../native-chat/agent-model-catalog/agent-model-catalog-failures'
import { AgentModelCatalogUnavailableError } from '../../native-chat/agent-model-catalog/agent-model-catalog-unavailable'
import { structuredAgentProgramMissing } from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { agentModelCatalogInputStamp } from '../../native-chat/agent-model-catalog/agent-model-catalog-input-stamp'

/** The environment for a background Claude listing; stops it without an internal model address or
 *  while login renewal is due. */
export async function guardClaudeListing(
  env: Record<string, string>,
  listing: { command: string; cwd: string; args: readonly string[]; signal?: AbortSignal }
): Promise<Record<string, string>> {
  const { signal } = listing
  const guarded = await guardClaudeEndpoint({
    env,
    cwd: listing.cwd,
    args: listing.args
  })
  if (!guarded) {
    if (structuredAgentProgramMissing(listing.command)) {
      throw new AgentModelCatalogUnavailableError({ reason: 'cliMissing' })
    }
    throw new AgentModelCatalogListingStoppedError(
      'Claude catalog probe skipped without an internal ANTHROPIC_BASE_URL'
    )
  }
  if (await claudeLoginRenewalDue(env, undefined, signal)) {
    throw new AgentModelCatalogListingStoppedError('Claude login renewal is due')
  }
  return { ...env, ...guarded }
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
