import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../shared/native-chat/native-chat-types'
import type { NativeChatSettledTurns } from '../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import {
  NATIVE_CHAT_APPEARANCE_ROOT_CLASS,
  nativeChatAppearanceStyle
} from '../appearance/native-chat-appearance-style'
import { NativeChatMessageList } from '../NativeChatMessageList'

const TURNS = 30
const START = Date.UTC(2026, 0, 1)
const PARAGRAPH = 'Read the settings, compared each value and noted what changed. '.repeat(4)

/** Each turn thinks, explains a step, runs a command, and repeats before its answer. */
function turnRows(turn: number, answered: boolean): NativeChatMessage[] {
  const rows: NativeChatMessage[] = []
  const add = (
    id: string,
    role: NativeChatMessage['role'],
    blocks: NativeChatBlock[],
    extra?: Partial<NativeChatMessage>
  ): void => {
    const timestamp = START + turn * 60_000 + rows.length * 1000
    rows.push({ id: `${id}-${turn}`, role, blocks, timestamp, source: 'transcript', ...extra })
  }
  const text = (value: string): NativeChatBlock => ({ type: 'text', text: value })
  add('prompt', 'user', [text(`Question ${turn}`)])
  add('thought', 'reasoning', [text(`Thought ${turn}.\n\n${`${PARAGRAPH}\n\n`.repeat(9)}`)], {
    state: 'completed'
  })
  for (let step = 0; step < 4; step += 1) {
    add(`step${step}`, 'assistant', [text(`Step ${turn}.${step}. ${PARAGRAPH}`)])
    add(`call${step}`, 'assistant', [
      { type: 'tool-call', name: 'Bash', input: { command: `cat step-${step}.txt` } },
      { type: 'tool-result', output: 'line\n'.repeat(30) }
    ])
  }
  if (answered) {
    add('answer', 'assistant', [text(`Answer ${turn}. ${PARAGRAPH.repeat(2)}`)])
  }
  return rows
}

function ReadingTranscript({ live }: { live: boolean }): React.JSX.Element {
  const [working, setWorking] = useState(live)
  const [replies, setReplies] = useState(0)
  const messages = Array.from({ length: TURNS }, (_, turn) =>
    turnRows(turn, !working || turn < TURNS - 1)
  ).flat()
  for (let reply = 0; reply < replies; reply += 1) {
    messages.push({
      id: `reply-${reply}`,
      role: 'assistant',
      blocks: [{ type: 'text', text: `New reply ${reply}. ${PARAGRAPH.repeat(3)}` }],
      timestamp: START + TURNS * 60_000 + reply,
      source: 'transcript'
    })
  }
  const settledTurns: NativeChatSettledTurns = new Map(
    Array.from({ length: working ? TURNS - 1 : TURNS }, (_, turn) => [
      `prompt-${turn}`,
      { startedAt: START + turn * 60_000, workedSeconds: 42 }
    ])
  )
  return (
    <div className="flex flex-col gap-2">
      <div
        data-native-chat-root=""
        className={`${NATIVE_CHAT_APPEARANCE_ROOT_CLASS} flex h-125 flex-col`}
        style={nativeChatAppearanceStyle({ theme: 'dark' })}
      >
        <NativeChatMessageList
          session={{
            agent: 'claude',
            sessionId: 'reading',
            status: 'ready',
            readPhase: 'ready',
            hasMore: false,
            loadingEarlier: false,
            olderHistoryGeneration: 0,
            loadEarlier: async () => 'applied',
            messages
          }}
          isWorking={working}
          expandSignal={false}
          workingStartedAt={working ? START + TURNS * 60_000 : null}
          settledTurns={settledTurns}
        />
      </div>
      <div className="flex gap-2">
        <Button onClick={() => setWorking(false)}>Finish turn</Button>
        <Button onClick={() => setReplies((count) => count + 3)}>Add replies</Button>
      </div>
    </div>
  )
}

export const settled = defineFixture({
  width: 760,
  render: () => <ReadingTranscript live={false} />
})
export const live = defineFixture({ width: 760, render: () => <ReadingTranscript live /> })
