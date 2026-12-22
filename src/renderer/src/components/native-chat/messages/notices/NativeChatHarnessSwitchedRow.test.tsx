// @vitest-environment happy-dom
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { structuredAgentSessionStatusBlock } from '../../../../../../shared/agent-session/view/structured-agent-session-status-block'
import { nativeChatNoticeLook } from '../../../../../../shared/native-chat/transcript/notices/native-chat-notice'

afterEach(() => {
  cleanup()
})

describe('harness-switched inline notice', () => {
  it('does not misclassify an ordinary status notice as a harness switch', () => {
    const block = structuredAgentSessionStatusBlock({
      kind: 'status',
      text: 'Context compacted',
      presentation: 'compaction'
    })
    expect(nativeChatNoticeLook(block)).toEqual({ kind: 'compaction', failure: null })
  })
})
