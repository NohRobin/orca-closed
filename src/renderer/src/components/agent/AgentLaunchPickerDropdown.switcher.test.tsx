// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import { AgentLaunchPickerDropdown } from './AgentLaunchPickerDropdown'
import { agentLaunchSetupModelFilter } from './agent-launch-setup-option-rows'
import { TooltipProvider } from '../ui/tooltip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'

afterEach(cleanup)

const MODELS = { claude: ['Opus 5.5', 'Sonnet 5.5'] }
const entry = (
  agent: 'claude' | 'opencode',
  label: string,
  extra?: Partial<AgentPickerEntry>
): AgentPickerEntry => ({
  agent,
  label,
  rows: [],
  surfaces: ['chat'],
  defaultSurface: 'chat',
  terminal: {},
  structured: {},
  catalog: {
    origin: 'probe',
    fetchedAt: 1,
    models:
      agent === 'opencode'
        ? [{ id: 'opencode-default', label: 'Default', isDefault: true, efforts: [] }]
        : MODELS[agent].map((id) => ({
            id,
            label: id,
            isDefault: false,
            isLegacy: id === 'GPT-6.1 Terra',
            efforts: []
          }))
  },
  catalogRead: 'settled',
  ...extra
})

const ENTRIES = [entry('claude', 'Claude')]

const search = () => document.querySelector<HTMLInputElement>('[cmdk-input]')!

function renderDropdown(props: {
  agent?: AgentPickerEntry['agent']
  keptAgent?: AgentPickerEntry['agent']
  variant?: 'launch' | 'switcher'
  inPopover?: boolean
  browseOnTab?: boolean
  entries?: AgentPickerEntry[]
  agentDisabledReason?: (entry: AgentPickerEntry) => string | null
  onPaneChange?: (agent: AgentPickerEntry['agent']) => void
  onPick?: (...args: unknown[]) => void
}) {
  render(
    <TooltipProvider>
      <AgentLaunchPickerDropdown
        entries={props.entries ?? ENTRIES}
        agent={props.agent ?? 'claude'}
        keptAgent={props.keptAgent}
        draftScope={{}}
        variant={props.variant}
        inPopover={props.inPopover}
        selectAgentOnTab={props.variant === 'switcher'}
        browseOnTab={props.browseOnTab}
        agentDisabledReason={props.agentDisabledReason}
        onPaneChange={props.onPaneChange ?? vi.fn()}
        onPick={props.onPick ?? vi.fn()}
        onClose={vi.fn()}
      />
    </TooltipProvider>
  )
}

it('keeps cmdk fuzzy subsequence matching with constant score in local setup search', () => {
  expect(agentLaunchSetupModelFilter('claude-opus-5-5', 'o55', ['Opus 5.5'])).toBe(1)
  expect(agentLaunchSetupModelFilter('gpt-6-sol', 'gpt-6-sol', ['GPT-6-Sol'])).toBe(1)
  expect(agentLaunchSetupModelFilter('gpt-6.2-sol', 'gpt-6-sol', ['GPT-6.2-Sol'])).toBe(1)
  expect(agentLaunchSetupModelFilter('claude-haiku-5-5', 'o55', ['Haiku 5.5'])).toBe(0)
})

it('uses 36px full-bleed rows in a 216px whole-row list and 38px footer in switcher variant', async () => {
  renderDropdown({ variant: 'switcher' })
  const cmd = document.querySelector<HTMLElement>('[data-slot="command"]')
  expect(cmd?.className).toContain('[&_[cmdk-group]]:p-0')
  expect(cmd?.className).toContain('[&_[cmdk-item]]:h-9')
  expect(cmd?.className).toContain('[&_[cmdk-item]]:rounded-none')
  const railRow = document.querySelector<HTMLElement>('[data-agent-launch-setup]')?.parentElement
    ?.parentElement
  expect(railRow?.style.height).toBe('216px')
  const footer = document.querySelector<HTMLElement>(
    '[data-agent-launch-picker] > [data-agent-launch-setup] > div:last-child'
  )
  expect(footer?.className).toMatch(/h-\[38px\].*border-t|border-t.*h-\[38px\]/)
})

it('renders the 38px full-width search bar, clear button, and Legacy badge in switcher variant', async () => {
  renderDropdown({ variant: 'switcher' })
  const input = search()
  expect(input.getAttribute('placeholder')).toBe('Search all models and agents…')
  expect(input.getAttribute('aria-label')).toBe('Search all models and agents…')
  expect(input.className).toContain('text-[13px]')
  const wrap = input.closest('[data-cmdk-input-wrapper]')
  expect(wrap?.className).toMatch(/h-\[38px\].*border-b|border-b.*h-\[38px\]/)
  expect(wrap?.querySelector('svg')?.getAttribute('class')).toMatch(
    /size-3\.5.*opacity-50|opacity-50.*size-3\.5/
  )
  expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull()
  await act(async () => fireEvent.change(input, { target: { value: 'GPT' } }))
  const clear = screen.getByRole('button', { name: 'Clear search' })
  expect(clear.classList).toContain('size-5')
  expect(
    screen.getByRole('option', { name: /GPT.*6\.1 Terra/ }).querySelector('[data-legacy-tag]')
      ?.textContent
  ).toBe('Legacy')
  expect(
    screen.getByRole('option', { name: /GPT.*6\.2-Sol/ }).querySelector('[data-legacy-tag]')
  ).toBeNull()
  await act(async () => fireEvent.click(clear))
  expect(input.value).toBe('')
})

it('does not crash when rendered with empty entries under React Compiler', () => {
  renderDropdown({ entries: [] })
  expect(document.querySelector('[data-agent-launch-picker]')).toBeNull()
  cleanup()
  renderDropdown({ variant: 'switcher', inPopover: true, entries: [] })
  expect(screen.getByRole('status')).toBeTruthy()
  expect(document.querySelector('[data-agent-launch-picker]')).toBeNull()
  cleanup()
  render(
    <TooltipProvider>
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger>Open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <AgentLaunchPickerDropdown
            entries={[]}
            agent="claude"
            draftScope={{}}
            variant="switcher"
            selectAgentOnTab
            choices={[{ id: 'default', label: 'Use chat default', onSelect: vi.fn() }]}
            onPaneChange={vi.fn()}
            onPick={vi.fn()}
            onClose={vi.fn()}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>
  )
  expect(screen.getByRole('menuitem', { name: 'Use chat default' })).toBeTruthy()
})
