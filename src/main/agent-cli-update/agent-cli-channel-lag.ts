import type {
  AgentCliChannelLag,
  AgentCliUpdate,
  AgentCliUpdateAgent
} from '../../shared/agent-launch/installation/agent-cli-update'
import {
  readSplitModelsNeedingCliUpdate,
  type AgentCliModelRequirementList
} from './agent-cli-model-requirements'
import type { OwnAgentCli } from './agent-cli-own-install'

export type AgentCliCheck = {
  update: AgentCliUpdate | null
  current: boolean
  channelLag: AgentCliChannelLag | null
} | null

/** Builds a check entry for both `behind` and `current` CLIs, attaching channel lag when models exceed `latest`. */
export async function buildAgentCliCheck(
  agent: AgentCliUpdateAgent,
  _cli: OwnAgentCli,
  version: string,
  latest: string,
  behind: boolean,
  buildUpdate: (models: AgentCliUpdate['models']) => AgentCliUpdate,
  list?: AgentCliModelRequirementList
): Promise<NonNullable<AgentCliCheck>> {
  const { reachable, channelLagged } = await readSplitModelsNeedingCliUpdate(
    agent,
    version,
    latest,
    list
  )
  const channelLag: AgentCliChannelLag | null = channelLagged.length
    ? {
        agent,
        installedVersion: version,
        channelLatestVersion: latest,
        models: channelLagged
      }
    : null
  return behind
    ? { update: buildUpdate(reachable.length ? reachable : undefined), current: false, channelLag }
    : { update: null, current: true, channelLag }
}
