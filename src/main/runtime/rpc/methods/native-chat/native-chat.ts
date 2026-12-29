import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'
import type {
  NativeChatTranscriptFrame,
  NativeChatTranscriptPage
} from '../../../../../shared/native-chat/transcript/streaming/native-chat-transcript-frames'
import {
  resolveNativeChatTranscriptAgent,
  type NativeChatTranscriptAgent
} from '../../../../../shared/native-chat/native-chat-agent-support'
import { subscribeNativeChatTranscript } from '../../../../native-chat/transcript-watch'
import { readNativeChatTranscriptTail } from '../../../../native-chat/transcript-tail-reader'
import type {
  NativeChatTranscriptSubscription,
  SubscribeNativeChatTranscriptArgs
} from '../../../../native-chat/transcript-watching/transcript-watch-contract'
import { nativeChatTranscriptPathOnExecutionHost } from '../../../../native-chat/transcript-filesystem/ssh-transcript-path'
import { defineMethod, defineStreamingMethod } from '../../core'
import { sanitizeNativeChatRpcImageBlock } from './native-chat-rpc-image-block'
import {
  boundNativeChatRpcPageByBytes,
  nativeChatRpcAppendBatches,
  openCodeHistoryBudget
} from './native-chat-rpc-page-bounds'
import { resumeIndex } from './native-chat-resume-index'
import {
  MOBILE_NATIVE_CHAT_MAX_WINDOW,
  NativeChatSession,
  NativeChatUnsubscribe
} from '../../../../../shared/rpc-contract/native-chat/native-chat-params'
import { HOST_COPY } from '../../../../../shared/host-copy/host-copy'

// Default to a small transcript tail for fast paired-client paint; clients page older history, while local IPC stays virtualized.
const MOBILE_NATIVE_CHAT_DEFAULT_WINDOW = 40

function sanitizeForClient(messages: readonly NativeChatMessage[]): NativeChatMessage[] {
  return messages.map((message) => ({
    ...message,
    blocks: message.blocks.map((block) =>
      block.type === 'image-ref' ? sanitizeNativeChatRpcImageBlock(block) : block
    )
  }))
}

/** Window every RPC client by message count. */
function windowTranscript(
  messages: readonly NativeChatMessage[],
  limit: number
): NativeChatMessage[] {
  const window = Math.min(Math.max(limit, 1), MOBILE_NATIVE_CHAT_MAX_WINDOW)
  return messages.length > window ? messages.slice(-window) : messages.slice()
}

function pageForClient(
  messages: readonly NativeChatMessage[],
  hasMore: boolean,
  beforeOffset: number,
  limit: number,
  agent: NativeChatTranscriptAgent | null,
  budget: number | undefined
): NativeChatTranscriptPage {
  const windowed = agent === 'opencode' ? messages : windowTranscript(messages, limit)
  const sanitized = sanitizeForClient(windowed)
  return budget === undefined
    ? { messages: sanitized, hasMore, beforeOffset }
    : boundNativeChatRpcPageByBytes(sanitized, hasMore, beforeOffset, budget)
}

export const NATIVE_CHAT_METHODS = [
  defineMethod({
    name: 'nativeChat.readSession',
    permission: 'workspace',
    share: 'not-shared',
    params: NativeChatSession,
    handler: async (params, { runtime, signal }) => {
      const limit = params.limit ?? MOBILE_NATIVE_CHAT_DEFAULT_WINDOW
      const agent = resolveNativeChatTranscriptAgent(params.agent)
      const result = await readNativeChatTranscriptTail(
        {
          agent: params.agent,
          sessionId: params.sessionId,
          transcriptPath: nativeChatTranscriptPathOnExecutionHost(
            runtime.getAgentProviderSessionRows(),
            params.sessionId,
            params.transcriptPath
          ),
          limit,
          beforeOffset: params.beforeOffset,
          sourceOrder: params.capabilities?.transcriptSourceOrder === 1
        },
        signal
      )
      return 'messages' in result
        ? {
            ...pageForClient(
              result.messages,
              result.hasMore,
              result.beforeOffset,
              limit,
              agent,
              openCodeHistoryBudget(agent)
            ),
            ...(result.lifecycle ? { lifecycle: result.lifecycle } : {})
          }
        : result
    }
  }),
  defineStreamingMethod({
    name: 'nativeChat.subscribe',
    permission: 'workspace',
    share: 'not-shared',
    params: NativeChatSession,
    handler: async (params, { runtime, connectionId, signal }, emitAny) => {
      const emit = (frame: NativeChatTranscriptFrame): void => emitAny(frame)
      if (signal?.aborted) {
        return
      }
      let closed = false
      let unsubscribe = (): void => {}
      const setupController = new AbortController()
      // Drain a bounded tail first, then appended turns merged by id. Use the supplied cleanup token or legacy agent:sessionId so unsubscribe matches.
      const cleanupToken = params.subscriptionId ?? `${params.agent}:${params.sessionId}`
      const subscriptionId = `nativeChat:${connectionId ?? 'local'}:${cleanupToken}`
      const limit = params.limit ?? MOBILE_NATIVE_CHAT_DEFAULT_WINDOW
      const sourceOrder = params.capabilities?.transcriptSourceOrder === 1
      const agent = resolveNativeChatTranscriptAgent(params.agent)
      const historyBudget = openCodeHistoryBudget(agent)
      const cleanup = (): void => {
        if (closed) {
          return
        }
        closed = true
        signal?.removeEventListener('abort', handleAbort)
        setupController.abort()
        unsubscribe()
        emit({ type: 'end' })
      }
      function handleAbort(): void {
        runtime.cleanupSubscription(subscriptionId)
      }
      signal?.addEventListener('abort', handleAbort, { once: true })
      runtime.registerSubscriptionCleanup(subscriptionId, cleanup, connectionId)
      if (signal?.aborted) {
        runtime.cleanupSubscription(subscriptionId)
        return
      }
      if (closed) {
        return
      }
      const subscribeArgs: SubscribeNativeChatTranscriptArgs = {
        agent: params.agent,
        sessionId: params.sessionId,
        transcriptPath: nativeChatTranscriptPathOnExecutionHost(
          runtime.getAgentProviderSessionRows(),
          params.sessionId,
          params.transcriptPath
        ),
        initialLimit: limit,
        sourceOrder,
        onInitialSnapshot: (messages, hasMore, beforeOffset, error, lifecycle) => {
          if (closed) {
            return
          }
          const resumeAt = resumeIndex(messages, params.resumeAfter, agent)
          const resumed = resumeAt !== -1
          const replay = resumed ? messages.slice(resumeAt) : messages
          const pageHasMore = resumeAt > 0 || hasMore
          const pageOffset = resumed ? messages[resumeAt].transcriptOrder! : beforeOffset
          // A resumed replay merges only while it starts at the client's row, so it goes oldest-first and newer rows follow as appends.
          const [head, ...rest] =
            resumed && historyBudget !== undefined
              ? nativeChatRpcAppendBatches(sanitizeForClient(replay), historyBudget)
              : []
          const page = head
            ? { messages: head, hasMore: pageHasMore, beforeOffset: pageOffset }
            : pageForClient(replay, pageHasMore, pageOffset, limit, agent, historyBudget)
          // Emit initial-read errors so a watching view cannot remain loading forever.
          emit({
            type: 'snapshot',
            ...page,
            ...(resumed ? { resumed } : {}),
            ...(error ? { error } : {}),
            ...(lifecycle ? { lifecycle } : {})
          })
          for (const batch of rest) {
            emit({ type: 'appended', messages: batch })
          }
        },
        ...(params.capabilities?.transcriptPending === 1
          ? {
              onTranscriptPending: () => {
                if (!closed) {
                  emit({ type: 'snapshot', messages: [], hasMore: false, pending: true })
                }
              }
            }
          : {}),
        onReplace: (messages, hasMore, beforeOffset, lifecycle) => {
          if (closed) {
            return
          }
          emit({
            type: 'replacement',
            ...pageForClient(messages, hasMore, beforeOffset, limit, agent, historyBudget),
            ...(lifecycle ? { lifecycle } : {})
          })
        },
        onAppend: (messages, lifecycle) => {
          if (closed) {
            return
          }
          const sanitized = sanitizeForClient(messages)
          const batches =
            sanitized.length > 0 && historyBudget !== undefined
              ? nativeChatRpcAppendBatches(sanitized, historyBudget)
              : [sanitized]
          for (const batch of batches) {
            emit({
              type: 'appended',
              messages: batch,
              ...(lifecycle && batch === batches.at(-1) ? { lifecycle } : {})
            })
          }
        }
      }
      let subscription: NativeChatTranscriptSubscription
      try {
        subscription = await subscribeNativeChatTranscript(subscribeArgs, setupController.signal)
      } catch (error) {
        if (closed || setupController.signal.aborted) {
          return
        }
        throw error
      }
      // The connection may have closed while the file was being resolved.
      if (closed) {
        subscription.unsubscribe()
        return
      }
      if (!subscription.watching) {
        emit({
          type: 'snapshot',
          messages: [],
          hasMore: false,
          error: HOST_COPY.transcriptUnavailable
        })
      }
      unsubscribe = subscription.unsubscribe
    }
  }),
  defineMethod({
    name: 'nativeChat.unsubscribe',
    permission: 'workspace',
    share: 'not-shared',
    params: NativeChatUnsubscribe,
    handler: async (params, { runtime, connectionId }) => {
      const connection = connectionId ?? 'local'
      if (params.subscriptionId) {
        runtime.cleanupSubscription(`nativeChat:${connection}:${params.subscriptionId}`)
        return { unsubscribed: true }
      }
      runtime.cleanupSubscriptionsByPrefix(`nativeChat:${connection}:`)
      return { unsubscribed: true }
    }
  })
]
