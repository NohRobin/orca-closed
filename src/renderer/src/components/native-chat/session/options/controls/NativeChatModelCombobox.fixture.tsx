import { TooltipProvider } from '@/components/ui/tooltip'
import { defineFixture } from '../../../../../component-fixtures/component-fixture'
import type {
  SessionOptionsCliUpdate,
  SessionOptionSelectChoice
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatModelCombobox } from './NativeChatModelCombobox'

const claudeChoices: SessionOptionSelectChoice[] = [
  { value: 'claude-opus-5', label: 'Opus 5' },
  { value: 'claude-sonnet-5', label: 'Sonnet 5' },
  { value: 'claude-opus-4-8', label: 'Opus 4.8', legacy: true }
]

const noop = () => {}
const claudeUpdate = (
  phase: SessionOptionsCliUpdate['phase'],
  runnable = true
): SessionOptionsCliUpdate => ({
  agent: 'claude',
  models: [{ id: 'claude-opus-5-5', name: 'Opus 5.5', minVersion: '2.1.280' }],
  runnable,
  manual: runnable ? null : { command: 'brew upgrade --cask claude-code' },
  phase,
  start: noop,
  openFailure: noop
})
const claudeHomebrewLag: SessionOptionsCliUpdate = {
  ...claudeUpdate('idle', false),
  models: [],
  manual: null,
  channelLag: {
    agent: 'claude',
    installedVersion: '2.1.275',
    channelLatestVersion: '2.1.275',
    models: [{ id: 'claude-opus-5-5', name: 'Opus 5.5', minVersion: '2.1.280' }],
    switchCommand: 'brew uninstall --cask claude-code && brew install --cask claude-code@latest'
  }
}

function picker(
  choices: SessionOptionSelectChoice[],
  cliUpdate: SessionOptionsCliUpdate,
  interact?: (frame: HTMLElement) => Promise<void>
) {
  return defineFixture({
    width: 340,
    render: () => (
      <TooltipProvider>
        <div className="native-chat-appearance rounded-md border bg-popover p-1 text-popover-foreground">
          <NativeChatModelCombobox
            choices={choices}
            currentValue={choices[0].value}
            readOnly={false}
            readOnlyReason={null}
            busy={false}
            onSelect={noop}
            cliUpdate={cliUpdate}
          />
        </div>
      </TooltipProvider>
    ),
    ...(interact ? { interact } : {})
  })
}

export const claudeTooOld = picker(claudeChoices, claudeUpdate('idle'))
export const claudeUpdating = picker(claudeChoices, claudeUpdate('running'))
export const claudeUpdateFailed = picker(claudeChoices, claudeUpdate('failed'))
export const claudeHomebrewCaskLag = picker(claudeChoices, claudeHomebrewLag)
