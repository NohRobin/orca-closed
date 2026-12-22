import { useState } from 'react'
import { Terminal } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { AgentLaunchPicker } from './AgentLaunchPicker'
import { AgentLaunchPickerMenu } from './AgentLaunchPickerMenu'
import type { NewTabAgentMenuModel } from './launch-menu/new-tab-agent-menu-model'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'

const level = (value: string, label: string) => ({ value, label })
const CLAUDE_EFFORTS = [
  level('low', 'Low'),
  level('medium', 'Medium'),
  level('high', 'High'),
  level('xhigh', 'Extra high'),
  level('max', 'Max')
]

function model(
  id: string,
  label: string,
  efforts: AgentSessionModelOption['efforts'],
  extra: Partial<AgentSessionModelOption> = {}
): AgentSessionModelOption {
  return { id, label, isDefault: false, efforts, defaultEffort: 'medium', ...extra }
}

function entry(
  agent: TuiAgent,
  label: string,
  surfaces: AgentPickerEntry['surfaces'],
  models: AgentSessionModelOption[] = []
): AgentPickerEntry {
  return {
    agent,
    label,
    rows: [
      surfaces.includes('terminal')
        ? { kind: 'cli', agent, ...(surfaces.includes('chat') ? { chat: true as const } : {}) }
        : { kind: 'chat-unavailable', agent, reason: 'not-installed' }
    ],
    surfaces,
    defaultSurface: 'terminal',
    terminal: {},
    structured: {},
    catalog: models.length
      ? { origin: 'probe', fetchedAt: 1, listingNamesConfiguredModel: true, models }
      : { origin: 'unknown' },
    catalogRead: 'settled'
  }
}

const claudeModels = [
  model('claude-opus-5-5', 'Opus 5.5', CLAUDE_EFFORTS, {
    isDefault: true,
    supportsFastMode: true
  }),
  model('claude-sonnet-5-5', 'Sonnet 5.5', CLAUDE_EFFORTS, { supportsFastMode: true }),
  model('claude-fable-5', 'Fable 5', CLAUDE_EFFORTS),
  model('claude-haiku-5-5', 'Haiku 5.5', CLAUDE_EFFORTS.slice(0, 3))
]

const ENTRIES: AgentPickerEntry[] = [
  entry('claude', 'Claude', ['chat', 'terminal'], claudeModels),
  entry('claude-agent-teams', 'Claude agent teams', ['terminal'], claudeModels),
  entry('opencode', 'OpenCode', [])
]

function menuModel(entries: AgentPickerEntry[]): NewTabAgentMenuModel {
  return {
    state: 'settled',
    rows: entries.flatMap((row) => row.rows),
    detection: {
      detectedIds: entries.map((row) => row.agent),
      isLoading: false,
      isRefreshing: false,
      detectionFailed: false,
      needsServerUpdate: false,
      refresh: async () => entries.map((row) => row.agent)
    }
  }
}

const MODEL = menuModel(ENTRIES)

// A listing that failed offers Retry; the owner key names the picker's live acquisition.

function HandOffField({ entries = ENTRIES }: { entries?: AgentPickerEntry[] }): React.JSX.Element {
  const [pick, setPick] = useState<{ agent: TuiAgent; draft?: AgentPickerDraft }>({
    agent: 'claude',
    draft: {
      agent: 'claude',
      surface: 'terminal',
      choices: { model: 'claude-opus-5-5', options: { effort: 'medium' } }
    }
  })
  return (
    <div className="min-h-[520px] bg-background p-4">
      <div className="w-[560px] space-y-1.5">
        <label className="text-xs font-medium">Agent</label>
        <AgentLaunchPicker
          model={entries === ENTRIES ? MODEL : menuModel(entries)}
          entries={entries}
          agent={pick.agent}
          value={pick.draft}
          cli={pick.draft?.surface !== 'chat'}
          onPick={(agent, draft) => setPick({ agent, draft })}
        />
      </div>
    </div>
  )
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 200))
const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click()
// The prompt composer is lazy; wait for it so the card has its full height.

const openDropdown = async () => {
  const trigger = document.querySelector<HTMLElement>('[data-agent-launch-picker-trigger]')
  trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  await settle()
}

export const dropdownClaude = defineFixture({
  width: 460,
  render: () => <HandOffField />,
  interact: openDropdown
})

export const dropdownNotInstalled = defineFixture({
  width: 460,
  render: () => <HandOffField />,
  interact: async () => {
    await openDropdown()
    click('[role="tab"][aria-label="OpenCode"]')
    await settle()
  }
})

// Hand off from a conversation saved in a workspace sub-folder: no agent starts a chat there.
function chatInSubfolder(
  agent: TuiAgent,
  label: string,
  models: AgentSessionModelOption[]
): AgentPickerEntry {
  const base = entry(agent, label, ['terminal'], models)
  return { ...base, rows: [...base.rows, { kind: 'chat-unavailable', agent, reason: 'subfolder' }] }
}

export const dropdownChatInSubfolder = defineFixture({
  width: 460,
  render: () => <HandOffField entries={[chatInSubfolder('claude', 'Claude', claudeModels)]} />,
  interact: openDropdown
})

export const dropdownSearch = defineFixture({
  width: 460,
  render: () => <HandOffField />,
  interact: async () => {
    await openDropdown()
    const input = document.querySelector<HTMLInputElement>('[cmdk-input]')
    if (input) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'gpt 6'
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await settle()
  }
})

/** The form holds Blank Terminal: its rail tile is the selected tab. */
export const dropdownBlankTerminalCurrent = defineFixture({
  width: 460,
  render: () => (
    <div className="min-h-[200px] bg-background p-4">
      <div className="w-[420px]">
        <AgentLaunchPicker
          model={MODEL}
          entries={ENTRIES}
          agent={null}
          emptyLabel="Blank Terminal"
          onSelectBlankTerminal={() => {}}
          onPick={() => {}}
        />
      </div>
    </div>
  ),
  interact: openDropdown
})

/** The + menu: hovering an agent row opens the same card, without tabs, over the prompt and Launch. */
function NewTabMenu({ entries = ENTRIES }: { entries?: AgentPickerEntry[] }): React.JSX.Element {
  return (
    <div className="min-h-[520px] bg-background p-4">
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger className="sr-only">+</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <AgentLaunchPickerMenu
            model={entries === ENTRIES ? MODEL : menuModel(entries)}
            entries={entries}
            hideSearch
            runLaunch={() => true}
          />
          <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <Terminal className="size-4" />
            Terminal
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export const newTabSubmenu = defineFixture({
  width: 760,
  render: () => <NewTabMenu />,
  interact: async () => {
    click('[aria-label="Configure Claude"]')
    await settle()
  }
})
