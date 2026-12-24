import type { EvalHostState } from './bot-automation-eval-host'
import WORLD from './bot-automation-eval-slack-world.json'

/** The waking thread's ref; null outside a Slack conversation. */
export function wakingThreadRef(state: Pick<EvalHostState, 'conversation'>): string | null {
  if (state.conversation?.source !== 'slack') {
    return null
  }
  const { channel, thread } = state.conversation.slack ?? {
    channel: WORLD.conversationChannel,
    thread: WORLD.conversationThread
  }
  return `slack:${WORLD.teamId}:${channel}:${thread}`
}
