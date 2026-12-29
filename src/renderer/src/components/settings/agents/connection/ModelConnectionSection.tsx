import type React from 'react'
import {
  MODEL_CONNECTION_AGENTS,
  type ModelConnectionAgent
} from '../../../../../../shared/model-connection/model-connection-check'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { MODEL_CONNECTION_SETTINGS_SECTION_ID } from '../../navigation/open-agent-settings'
import { getModelConnectionDescription, getModelConnectionTitle } from './model-connection-copy'
import { ModelConnectionRow } from './ModelConnectionRow'
import { useModelConnectionCheck } from './use-model-connection-check'

function AgentConnection({ agent }: { agent: ModelConnectionAgent }): React.JSX.Element {
  const { state, check, cancel } = useModelConnectionCheck(agent)
  return (
    <ModelConnectionRow
      agent={agent}
      label={getAgentLabel(agent)}
      state={state}
      onCheck={check}
      onCancel={cancel}
    />
  )
}

/** Desktop only: it runs the programs installed on this computer. */
export function ModelConnectionSection(): React.JSX.Element {
  const t = useTranslate()
  return (
    <SettingsGroup
      id={MODEL_CONNECTION_SETTINGS_SECTION_ID}
      title={getModelConnectionTitle(t)}
      description={getModelConnectionDescription(t)}
    >
      {MODEL_CONNECTION_AGENTS.map((agent) => (
        <AgentConnection key={agent} agent={agent} />
      ))}
    </SettingsGroup>
  )
}
