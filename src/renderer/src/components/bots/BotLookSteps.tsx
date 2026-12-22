import { useMemo } from 'react'
import { Check, LoaderCircle, X } from 'lucide-react'
import { botTarget, type BotOnHost } from '@/lib/bot-hosts'

import { cn } from '@/lib/class-names'
import { useStructuredAgentSessionRead } from '../native-chat/session/structured/read/use-structured-agent-session-read'
import { projectStructuredAgentSessionMessages } from '../native-chat/conversation/projection/structured-agent-session-message-projection'
import { nativeChatToolRowVerb } from '../native-chat/tools/lines/native-chat-tool-line-label'
import { NativeChatToolIcon } from '../native-chat/tools/lines/NativeChatToolIcon'
import { nativeChatToolLineLabel } from '../../../../shared/native-chat/tools/native-chat-tool-line-label'
import { LOOK_STEPS_SHOWN, lookSteps, type LookStep } from '../../../../shared/bots/bot-look-steps'
import { ORCA_CLI_SHELL_LAUNCHER } from '../../../../shared/cli/orca-cli-display-command'

function stepText(step: LookStep): string {
  if (step.kind === 'tool') {
    // The words the chat's own row shows for this call.
    const label = nativeChatToolLineLabel(step.call, step.result)
    // Why: look-around steps never carry the launcher as a quoted argument (the policy refuses double
    // quotes), and the label is already collapsed and clipped, so every copy reads as `orca`.
    const target = label.target.replaceAll(ORCA_CLI_SHELL_LAUNCHER, 'orca')
    if (!label.verb) {
      return target || step.call.name
    }
    const verb = nativeChatToolRowVerb(label.verb)
    return target ? `${verb} ${target}` : verb
  }
  return ''
}

function StepIcon({ step }: { step: LookStep }): React.JSX.Element {
  return step.kind === 'tool' ? (
    <NativeChatToolIcon
      rowWord={step.call.name}
      mcpIdentity={step.call.mcpIdentity}
      input={step.call.input}
    />
  ) : (
    <span className="size-4 shrink-0" />
  )
}

/** The running look's latest steps, read from its own session as its chat would show them. */
export function BotLookSteps({
  bot,
  sessionId
}: {
  bot: BotOnHost
  sessionId: string
}): React.JSX.Element | null {
  // Not viewed: reading the look's steps leaves its session unread like any other.
  const { state } = useStructuredAgentSessionRead({
    sessionId,
    target: botTarget(bot),
    isViewed: false
  })
  const steps = useMemo(
    () =>
      lookSteps(projectStructuredAgentSessionMessages(state.items, [], state.submissions))
        .filter((step) => step.kind === 'tool')
        .slice(-LOOK_STEPS_SHOWN),
    [state.items, state.submissions]
  )
  if (steps.length === 0) {
    return null
  }
  return (
    <div className="mx-2 mb-1.5 flex flex-col gap-1 border-l border-border py-0.5 pl-2.5">
      {steps.map((step) => (
        <div
          key={step.position}
          className={cn(
            'flex min-w-0 items-center gap-1.5 text-2xs',
            step.state === 'running' ? 'text-foreground' : 'text-muted-foreground'
          )}
        >
          <StepIcon step={step} />
          <span className="min-w-0 flex-1 truncate">{stepText(step)}</span>
          {step.state === 'running' ? (
            <LoaderCircle className="size-3 shrink-0 animate-spin" />
          ) : step.state === 'failed' ? (
            <X className="size-3 shrink-0" />
          ) : (
            <Check className="size-3 shrink-0" />
          )}
        </div>
      ))}
    </div>
  )
}
