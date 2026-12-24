// A bot automation's target, as automation.create and automation.update take it.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { requiredString } from './rpc-param-primitives'
import { BotAgentSetupSchema } from '../bots/bot-agent-setup'

export const AutomationBotTarget = lazyZodSchema(() =>
  z.object({
    botId: requiredString('Missing bot id'),
    runsIn: z.enum(['new', 'chat']),
    chat: z
      .object({ sessionId: requiredString('Missing chat id'), title: z.string().optional() })
      .optional(),
    letBotReact: z.boolean().optional(),
    agentSetup: BotAgentSetupSchema.optional(),
    resultsTo: z.union([z.literal('chat'), z.literal('none')])
  })
)

export const AutomationEventTriggers = lazyZodSchema(() => z.array(z.never()).max(0).optional())

export const AutomationOnceParam = lazyZodSchema(() =>
  z
    .object({
      by: z.number().finite().positive().optional(),
      waitFor: z.string().min(1).max(200).optional()
    })
    .optional()
)

export const AutomationOnce = AutomationOnceParam
