import { expect, it } from 'vitest'
import {
  demandAgentPickerModelEfforts,
  observeAgentPickerAcquisition
} from './agent-launch-picker-acquisition'

import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

const ENTRY: AgentPickerEntry = {
  agent: 'opencode',
  label: 'OpenCode',
  rows: [],
  surfaces: ['chat'],
  defaultSurface: 'chat',
  terminal: { options: {} },
  structured: { options: {} },
  catalog: { origin: 'unknown' }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

it('demands efforts on selection sequentially without losing queued models', async () => {
  const entry: AgentPickerEntry = { ...ENTRY, agent: 'opencode2', label: 'OpenCode 2' }
  const row = (id: string, unknown = true) => ({
    id,
    label: id,
    isDefault: false,
    efforts: unknown ? [] : [{ value: 'high', label: 'High' }],
    ...(unknown ? { effortsKnown: false as const } : {})
  })
  const initial: AgentPickerEntry['catalog'] = {
    origin: 'probe',
    fetchedAt: 0,
    models: [row('a', false), row('b'), row('c')]
  }
  const demanded: (string | undefined)[] = []
  let shown: AgentPickerEntry[] = []
  const known = new Set<string>(['a'])
  const stop = observeAgentPickerAcquisition(
    'demand-model-efforts',
    [entry],
    {
      canDiscoverEfforts: true,
      catalog: async (_e, wait, _s, _r, model) => {
        demanded.push(model)
        if (!model || !wait) {
          return model ? { ...initial, listingInProgress: true } : initial
        }
        known.add(model)
        return {
          origin: 'probe',
          fetchedAt: known.size,
          models: ['a', 'b', 'c'].map((id) => row(id, !known.has(id)))
        }
      },
      support: async () => undefined
    },
    { publish: (entries) => (shown = entries), selected: () => 'opencode2' }
  )
  await settle()
  for (const id of ['b', 'c', 'b']) {
    demandAgentPickerModelEfforts('demand-model-efforts', 'opencode2', id)
  }
  for (let i = 0; i < 6; i++) {
    await settle()
  }
  expect(demanded).toEqual([undefined, 'b', 'b', 'c', 'c'])
  const models = shown[0].catalog.origin !== 'unknown' ? shown[0].catalog.models : []
  expect(models.map((m) => m.efforts[0]?.value)).toEqual(['high', 'high', 'high'])
  stop()
})

/** Launch support that rejects as an ambiguous selector once, then resolves. */
