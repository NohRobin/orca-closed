import { defineFixture } from '../../../../component-fixtures/component-fixture'

import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatNoticeRow } from './NativeChatNoticeRow'
import {
  lookAroundOffNoteBody,
  tidyUpOffNoteBody,
  type LookAroundOffNote
} from '../../../../../../shared/bots/bot-look-around-off-note'

import { AGENT_SESSION_TURN_NOTICE_PRESENTATION } from '../../../../../../shared/agent-session/journal/agent-session-turn-notice'
import {
  AGENT_ACCOUNT_SWITCH_FRAME_KIND,
  agentAccountSwitchText,
  type AgentAccountSwitchNotice
} from '../../../../../../shared/native-chat/transcript/notices/agent-account-switch-notice'
import {
  AGENT_PERMISSION_NEXT_MESSAGE_FRAME_KIND,
  agentPermissionNextMessageText
} from '../../../../../../shared/native-chat/transcript/notices/agent-permission-next-message-notice'

function guardianReview(text: string): NativeChatTextBlock {
  const head = JSON.stringify({ message: text })
  return {
    type: 'text',
    text,
    tone: 'warning',
    providerFrame: {
      provider: 'opencode',
      kind: 'notification:guardianWarning',
      payload: { head, byteLength: head.length, digest: 'synthetic', truncated: false }
    }
  }
}

const reviews = [
  guardianReview(
    'Automatic approval review approved (risk: medium, authorization: high): Read-only status query.'
  ),
  guardianReview(
    'Automatic approval review denied (risk: high, authorization: low): Writes outside the workspace.'
  )
]

function GuardianReviewNotices() {
  return (
    <div className="native-chat-appearance space-y-2 p-4">
      {reviews.map((block) => (
        <NativeChatNoticeRow key={block.text} block={block} />
      ))}
    </div>
  )
}

export const guardianReviewsCollapsed = defineFixture({
  width: 720,
  render: () => <GuardianReviewNotices />
})

export const guardianReviewsExpanded = defineFixture({
  width: 720,
  render: () => <GuardianReviewNotices />,
  interact: (frame) => {
    frame.querySelectorAll('summary').forEach((summary) => summary.click())
  }
})

function ContextNotes(): React.JSX.Element {
  const at = Date.parse('2026-11-14T17:55:00Z')
  const notes: NativeChatTextBlock[] = [
    { type: 'text', text: '', botContext: { botId: 'b1', changed: ['memory'] } },
    { type: 'text', text: '', botContext: { botId: 'b1', changed: ['soul'] } },
    { type: 'text', text: '', botContext: { botId: 'b1', changed: ['soul', 'memory'] } }
  ]
  return (
    <div className="flex flex-col gap-1 bg-chat-pane p-4">
      {notes.map((block, index) => (
        <NativeChatNoticeRow
          key={block.botContext?.changed.join()}
          block={block}
          timestamp={at + index * 60_000}
        />
      ))}
    </div>
  )
}

export const contextNotes = defineFixture({ width: 600, render: () => <ContextNotes /> })

export const contextNotesNarrow = defineFixture({ width: 340, render: () => <ContextNotes /> })

// The Home Chat lines failed looks and tidy-ups leave when they turn themselves off.
function LookAroundOffNotes(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-1 bg-chat-pane p-4">
      {[10, 1].map((count) => (
        <NativeChatNoticeRow key={count} block={lookAroundOffNoteBlock({ botId: 'b1', count })} />
      ))}
      <NativeChatNoticeRow block={tidyUpOffNoteBlock()} />
    </div>
  )
}

function lookAroundOffNoteBlock(note: LookAroundOffNote): NativeChatTextBlock {
  const { text, presentation, lookAroundOff } = lookAroundOffNoteBody(note)
  return { type: 'text', text, presentation, lookAroundOff }
}

function tidyUpOffNoteBlock(): NativeChatTextBlock {
  const { text, presentation, tidyUpOff } = tidyUpOffNoteBody({
    botId: 'b1',
    count: 10,
    error: 'The agent exited before it answered.'
  })
  return { type: 'text', text, presentation, tidyUpOff }
}

export const lookAroundOff = defineFixture({ width: 600, render: () => <LookAroundOffNotes /> })

function AccountSwitchNote({ notice }: { notice: AgentAccountSwitchNotice }): React.JSX.Element {
  const head = JSON.stringify(notice)
  // The row the host writes into a chat about its saved account.
  const block: NativeChatTextBlock = {
    type: 'text',
    text: agentAccountSwitchText(notice),
    tone: 'notice',
    presentation: AGENT_SESSION_TURN_NOTICE_PRESENTATION,
    providerFrame: {
      provider: 'orca',
      kind: AGENT_ACCOUNT_SWITCH_FRAME_KIND,
      payload: { head, byteLength: head.length, digest: 'synthetic', truncated: false }
    }
  }
  return (
    <div className="bg-chat-pane p-4">
      <NativeChatNoticeRow block={block} agentName="Claude" />
    </div>
  )
}

// A chat still running a turn when the account was switched.
export const accountSwitch = defineFixture({
  width: 600,
  render: () => (
    <AccountSwitchNote notice={{ from: 'personal@example.com', to: 'work@example.com' }} />
  )
})

// A Claude chat where Full access was picked during a running reply that can't take it live.
export const permissionNextMessage = defineFixture({
  width: 600,
  render: () => {
    const notice = { mode: 'full-access' as const, agent: 'claude' }
    const head = JSON.stringify(notice)
    const block: NativeChatTextBlock = {
      type: 'text',
      text: agentPermissionNextMessageText(notice),
      tone: 'notice',
      presentation: AGENT_SESSION_TURN_NOTICE_PRESENTATION,
      providerFrame: {
        provider: 'orca',
        kind: AGENT_PERMISSION_NEXT_MESSAGE_FRAME_KIND,
        payload: { head, byteLength: head.length, digest: 'synthetic', truncated: false }
      }
    }
    return (
      <div className="native-chat-appearance bg-chat-pane p-4">
        <NativeChatNoticeRow block={block} agentName="Claude" />
      </div>
    )
  }
})
