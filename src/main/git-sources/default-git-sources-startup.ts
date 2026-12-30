import { registerDefaultGitSources } from './default-git-sources'
import { gitSourceRuntimeOf } from './git-source-runtime'
import type { GitSourceSkillRuntime } from './git-source-skills'

export async function startDefaultGitSources(runtime: GitSourceSkillRuntime): Promise<void> {
  await registerDefaultGitSources(gitSourceRuntimeOf(runtime))
}
