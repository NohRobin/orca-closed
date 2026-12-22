// @vitest-environment happy-dom

import { useState } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentPickerEntry } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'

import { useAppStore } from '@/store'

import { NativeChatSessionOptionPickers } from './NativeChatSessionOptionPickers'
import { resetClientAppVersionForTests } from './NativeChatHarnessSwitcherPopover'
import { TooltipProvider } from '../../../../ui/tooltip'
import type { NewTabAgentMenuRow } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import type {
  NativeChatHarnessSwitchControl,
  NativeChatHarnessSwitchUnavailable
} from '../structured/use-native-chat-harness-switch'

const release = vi.hoisted(() => ({ on: true }))
vi.mock(
  '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({ isAgentSessionProviderSwitchReleased: () => release.on })
)

const observedRows = vi.hoisted((): { rows: NewTabAgentMenuRow[] } => ({ rows: [] }))
const inventoryAgentsSeen = vi.hoisted((): { agents: string[] } => ({ agents: [] }))
const { retryAgentPickerCatalog, forgetHostModelCatalogSnapshots } = vi.hoisted(() => ({
  retryAgentPickerCatalog: vi.fn(),
  forgetHostModelCatalogSnapshots: vi.fn()
}))
vi.mock('@/lib/agent-session/launch/inventory/useAgentDetectionTarget', () => ({
  useAgentDetectionTargetForWorktree: () => undefined
}))
vi.mock('../../../../agent/agent-launch-picker-acquisition', () => ({
  retryAgentPickerCatalog
}))
vi.mock('@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots', () => ({
  forgetHostModelCatalogSnapshots
}))
vi.mock('../../../../agent/launch-menu/use-new-tab-agent-menu-rows', () => ({
  useAgentMenuObservation: () => ({
    model: { state: 'settled' as const, rows: observedRows.rows }
  })
}))
vi.mock('../../../../agent/use-agent-launch-picker-inventory', () => ({
  useAgentLaunchPickerInventory: (_worktreeId: unknown, model: { rows?: NewTabAgentMenuRow[] }) => {
    const rows = model.rows ?? []
    inventoryAgentsSeen.agents = rows.map((row) => row.agent)
    return rows.map((row) => ({
      agent: row.agent,
      label: 'Claude',
      rows: [row],
      surfaces: ['chat' as const],
      defaultSurface: 'chat' as const,
      terminal: {},
      structured: {},
      catalog: {
        origin: 'probe' as const,
        fetchedAt: 1,
        models: (row.agent === 'claude' ? ['Opus 5.5', 'Sonnet 5.5'] : ['GPT-6.2-Sol']).map(
          (id) => ({ id, label: id, isDefault: false, efforts: [] })
        )
      },
      catalogRead: 'settled' as const
    }))
  }
}))

afterEach(() => {
  cleanup()
  release.on = true
  observedRows.rows = []
  inventoryAgentsSeen.agents = []
  retryAgentPickerCatalog.mockReset()
  forgetHostModelCatalogSnapshots.mockReset()
  resetClientAppVersionForTests()
  useAppStore.setState({
    runtimeEnvironments: [],
    runtimeStatusByEnvironmentId: new Map(),
    agentCliUpdates: new Map()
  })
  vi.restoreAllMocks()
})

const MODELS = { claude: ['Opus 5.5', 'Sonnet 5.5'] }
const opt = (
  id: string,
  label: string,
  kind: SessionOptionDescriptor['kind'],
  category?: SessionOptionDescriptor['category']
): SessionOptionDescriptor => ({
  id,
  category,
  label,
  transport: 'agent-session',
  settable: true,
  valueSource: 'reported',
  kind
})
const entry = (
  agent: 'claude',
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
    models: MODELS[agent].map((id) => ({ id, label: id, isDefault: false, efforts: [] }))
  },
  catalogRead: 'settled',
  ...extra
})

const ENTRIES = [entry('claude', 'Claude')]
const LIVE: SessionOptionDescriptor[] = [
  opt(
    'model',
    'Model',
    {
      type: 'select',
      currentValue: 'Sonnet 5.5',
      choices: MODELS.claude.map((value) => ({ value, label: value }))
    },
    'model'
  )
]
const EFFORT_FAST: SessionOptionDescriptor[] = [
  opt(
    'effort',
    'Effort',
    {
      type: 'select',
      currentValue: 'medium',
      choices: [
        { value: 'medium', label: 'Medium' },
        { value: 'xhigh', label: 'Extra high' }
      ]
    },
    'thought_level'
  ),
  opt('fastMode', 'Fast mode', { type: 'boolean', currentValue: true })
]

function Harness({
  onSwitch = vi.fn(),
  onSwitchWithLabel,
  onSet = vi.fn(),
  entries = ENTRIES,
  snapshot = LIVE,
  initialPick = null,
  unavailable,
  target,
  defaultOpen = true,
  refuseSwitch = false,
  demandModelCatalog,
  checkCliUpdate
}: {
  onSwitch?: (agent: string, options?: Readonly<Record<string, string>>) => void
  onSwitchWithLabel?: (
    agent: string,
    options?: Readonly<Record<string, string>>,
    modelLabel?: string
  ) => void
  onSet?: (id: string, value: unknown) => void
  entries?: AgentPickerEntry[] | null
  snapshot?: SessionOptionDescriptor[]
  initialPick?: NativeChatHarnessSwitchControl['pendingSwitch']
  unavailable?: NativeChatHarnessSwitchUnavailable
  target?: NativeChatHarnessSwitchControl['target']
  defaultOpen?: boolean
  refuseSwitch?: boolean
  demandModelCatalog?: () => void
  checkCliUpdate?: () => void
}) {
  const [pick, setPick] = useState(initialPick)
  const [targetModelLabel, setTargetModelLabel] = useState<string | undefined>(undefined)
  const surface: SessionOptionsSurface = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    ...(demandModelCatalog ? { demandModelCatalog } : {}),
    ...(checkCliUpdate ? { checkCliUpdate } : {}),
    setOption: async (id, value) => (onSet(id, value), { ok: true, snapshot }),
    invokeAction: async () => ({ ok: true, snapshot })
  }
  const pickedOptions =
    pick && (pick.model || pick.effort)
      ? { ...(pick.model && { model: pick.model }), ...(pick.effort && { effort: pick.effort }) }
      : undefined
  const harnessSwitch: NativeChatHarnessSwitchControl = {
    activeAgent: 'claude',
    selectedAgent: pick?.agent ?? 'claude',
    pendingSwitch: pick,
    ...(targetModelLabel ? { targetModelLabel } : {}),
    pickedTargetSelection: pick
      ? { agent: pick.agent, ...(pickedOptions && { options: pickedOptions }) }
      : undefined,
    switching: false,
    ...(target ? { target } : {}),
    ...(entries ? { entries } : {}),
    ...(unavailable ? { unavailable } : {}),
    switchTo: async (agent, options, modelLabel) => {
      onSwitch(agent, options)
      onSwitchWithLabel?.(agent, options, modelLabel)
      if (refuseSwitch) {
        return false
      }
      setTargetModelLabel(agent === 'claude' ? undefined : modelLabel)
      setPick(
        agent === 'claude'
          ? null
          : {
              agent,
              ...(options?.model ? { model: options.model } : {}),
              ...(options?.effort ? { effort: options.effort } : {})
            }
      )
      return true
    }
  }
  return (
    <TooltipProvider>
      <NativeChatSessionOptionPickers
        surface={surface}
        snapshot={snapshot}
        isWorking={false}
        harnessSwitch={harnessSwitch}
        defaultOpen={defaultOpen}
      />
    </TooltipProvider>
  )
}

it('keeps the switching-off in-chat picker and trigger identical to main', () => {
  release.on = false
  const onSwitch = vi.fn()
  render(<Harness onSwitch={onSwitch} snapshot={[...LIVE, ...EFFORT_FAST]} />)
  expect(document.querySelector('[data-agent-launch-picker]')).toBeNull()
  expect(screen.queryByRole('tab')).toBeNull()
  expect(screen.getByRole('option', { name: /Sonnet 5\.5/ })).toBeTruthy()
  const trigger = screen.getByRole('button', {
    name: 'Model Sonnet 5.5 · Medium, Effort Med · Fast'
  })
  expect(trigger.querySelector('[data-agent-icon]')).toBeNull()
  expect(trigger.getAttribute('aria-description')).toBeNull()
  expect(trigger.querySelector('[data-composer-label]')?.textContent).toBe('Sonnet 5.5Med · Fast')
  expect(onSwitch).not.toHaveBeenCalled()
})
