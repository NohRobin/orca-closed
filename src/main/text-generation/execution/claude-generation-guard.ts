import { getAgentLaunchExecutableName } from '../../../shared/agent-launch/startup/agent-command-line-intent'
import { parseWslUncPath, toLinuxPath } from '../../../shared/file-access/wsl-paths'
import { mergeCommandEnvironment } from '../../../shared/shell/launch/command-environment'
import {
  generationArgumentText,
  type GenerationArgument
} from '../../../shared/source-control/ai/generation/generation-argument'
import type { CommitMessagePlan } from '../../../shared/source-control/ai/generation/commit-message-plan'
import {
  guardClaudeEndpoint,
  guardWslClaudeEndpoint
} from '../../claude/provider-guard/claude-endpoint-guard'

type GenerationPlan = Pick<CommitMessagePlan<GenerationArgument>, 'binary' | 'args' | 'env'>

/** The plan with Claude Code pinned to its internal model address; null when it must not start.
 *  Other agents' plans pass unchanged. */
export async function guardClaudeGeneration<Plan extends GenerationPlan>(
  plan: Plan,
  target: {
    agentId: string
    cwd: string
    env?: NodeJS.ProcessEnv
    wslDistro?: string
    remote?: boolean
  }
): Promise<Plan | null> {
  if (target.agentId !== 'claude' && getAgentLaunchExecutableName(plan.binary) !== 'claude') {
    return plan
  }
  // Nothing here can read a remote host's settings.
  if (target.remote) {
    return null
  }
  const args = plan.args.map(generationArgumentText)
  const guarded = target.wslDistro
    ? await guardWslClaudeEndpoint({
        distro: target.wslDistro,
        cwd: parseWslUncPath(target.cwd)?.linuxPath ?? toLinuxPath(target.cwd),
        env: plan.env ?? {},
        args
      })
    : await guardClaudeEndpoint({
        env: mergeCommandEnvironment(target.env ?? process.env, plan.env, process.platform) ?? {},
        cwd: target.cwd,
        args
      })
  return guarded && { ...plan, env: { ...plan.env, ...guarded } }
}
