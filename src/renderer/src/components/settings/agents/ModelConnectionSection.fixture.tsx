import type { ModelConnectionCheckState } from './connection/use-model-connection-check'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { ModelConnectionRow } from './connection/ModelConnectionRow'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import {
  getModelConnectionDescription,
  getModelConnectionTitle
} from './connection/model-connection-copy'

function rows(claude: ModelConnectionCheckState, opencode: ModelConnectionCheckState) {
  return defineFixture({
    width: 640,
    render: () => (
      <SettingsGroup
        title={getModelConnectionTitle()}
        description={getModelConnectionDescription()}
      >
        <ModelConnectionRow
          agent="claude"
          label="Claude Code"
          state={claude}
          onCheck={() => {}}
          onCancel={() => {}}
        />
        <ModelConnectionRow
          agent="opencode"
          label="OpenCode"
          state={opencode}
          onCheck={() => {}}
          onCancel={() => {}}
        />
      </SettingsGroup>
    )
  })
}

export const runningAndIdle = rows({ phase: 'running', step: 'answer' }, { phase: 'idle' })
export const passedAndFailed = rows(
  { phase: 'done', result: { status: 'passed' } },
  { phase: 'done', result: { status: 'failed', step: 'answer', problem: 'authFailed' } }
)
