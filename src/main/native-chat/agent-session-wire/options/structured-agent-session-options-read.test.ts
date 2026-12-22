import { expect, it } from 'vitest'
import { CLAUDE_STRUCTURED_AGENT } from '../../../claude/structured/claude-structured-agent-definition'
import { claudeFallbackModelOptions } from '../../../claude/structured/launch/claude-structured-fallback-models'
import { optionRefreshHost } from '../host/testing/structured-agent-session-option-refresh.test-fixture'

it('reconciles unsupported Claude effort while keeping chatEfforts', async () => {
  const levels = (values: string[]) => values.map((value) => ({ value, label: value }))
  const claudeModels = [
    {
      id: 'opus',
      resolvedModel: 'claude-opus-5-5',
      label: 'Opus',
      isDefault: false,
      efforts: levels(['low', 'medium', 'high', 'xhigh', 'max']),
      chatEfforts: [{ value: 'ultracode', label: 'Ultracode' }]
    },
    {
      id: 'haiku',
      resolvedModel: 'claude-haiku-4-5',
      label: 'Haiku',
      isDefault: false,
      efforts: []
    }
  ]
  const haikuHost = optionRefreshHost({
    provider: 'claude',
    options: { model: 'haiku', effort: 'ultracode' },
    definition: CLAUDE_STRUCTURED_AGENT
  })
  haikuHost.models = claudeModels
  const haikuRead = await haikuHost.read()
  expect(haikuRead.current.model).toBe('haiku')
  expect(haikuRead.current.effort).toBeUndefined()
  expect(haikuRead.current.acceptedInputSources).toEqual({ model: 'saved', fastMode: 'policy' })

  const opusHost = optionRefreshHost({
    provider: 'claude',
    options: { model: 'opus', effort: 'ultracode' },
    definition: CLAUDE_STRUCTURED_AGENT
  })
  opusHost.models = claudeModels
  expect((await opusHost.read()).current).toMatchObject({
    model: 'opus',
    effort: 'ultracode',
    acceptedInputSources: { model: 'saved', effort: 'saved' }
  })
})

it("keeps a live Claude alias model's reported effort with no saved effort", async () => {
  const rows = claudeFallbackModelOptions()
  const host = optionRefreshHost({
    provider: 'claude',
    options: { model: 'opus' },
    definition: CLAUDE_STRUCTURED_AGENT
  })
  host.models = rows
  host.live = {
    models: rows,
    current: { model: 'claude-opus-5-5', effort: 'max', confirmed: ['model', 'effort'] }
  }
  expect((await host.read()).current).toMatchObject({ model: 'opus', effort: 'max' })
})
