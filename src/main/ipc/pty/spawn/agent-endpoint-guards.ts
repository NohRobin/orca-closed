import { applyClaudeEndpointGuard } from '../../../claude/provider-guard/claude-pty-endpoint-guard'
import { applyOpenCodeProviderGuard } from '../../../opencode/provider-guard/opencode-pty-provider-guard'

/** Keeps every agent a new terminal can start on internal models; each may refuse the launch. */
export async function applyAgentEndpointGuards(
  launch: Parameters<typeof applyClaudeEndpointGuard>[0] &
    Parameters<typeof applyOpenCodeProviderGuard>[0]
): Promise<void> {
  await applyOpenCodeProviderGuard(launch)
  await applyClaudeEndpointGuard(launch)
}
