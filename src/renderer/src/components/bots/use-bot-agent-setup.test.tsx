// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'

import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useBotAgentSetup } from './use-bot-agent-setup'
import type { BotAgentMenu } from './use-bot-agent-choices'

const settled: Pick<BotAgentMenu, 'choices' | 'defaultAgent'> = {
  choices: ['claude'],
  defaultAgent: 'opencode'
}

it('marks any agent pick dirty, until reset, so leaving confirms the discard', () => {
  const { result } = renderHook(() => useBotAgentSetup(settled, LOCAL_EXECUTION_HOST_ID))
  expect(result.current.dirty).toBe(false)
  act(() => result.current.setSetup({ agent: 'claude' }))
  expect(result.current.dirty).toBe(true)
  act(() => result.current.reset())
  expect(result.current.dirty).toBe(false)
  act(() => result.current.chatDefault.onChoose())
  expect(result.current.dirty).toBe(true)
})
