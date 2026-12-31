import {
  hasWikiReadCitation,
  readWikiCitations,
  type WikiCitation
} from '../../git-sources/wiki-citations'
import type {
  NativeChatBlock,
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../native-chat-types'
import { isCommandToolName } from './native-chat-tool-activity'
import { nativeChatFullCommand } from './native-chat-tool-input-text'
import { pairToolBlocks } from './native-chat-tool-pairs'
import { nativeChatWikiReadPages } from './native-chat-wiki-read-command'

function wikiReadPages(call: NativeChatToolCallBlock): string[] | null {
  if (!isCommandToolName(call.name) || (call.state !== undefined && call.state !== 'completed')) {
    return null
  }
  const command = nativeChatFullCommand(call.input)
  return command ? nativeChatWikiReadPages(command) : null
}

export function nativeChatWikiCitationsByTurn(
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[]
): Map<string, WikiCitation[]> {
  const readsByTurn = new Map<string, Set<NativeChatToolResultBlock>>()
  for (const [index, message] of messages.entries()) {
    const key = turnKeys[index]
    if (key === undefined) {
      continue
    }
    for (const block of message.blocks) {
      if (block.type !== 'tool-result' || block.isError || !hasWikiReadCitation(block.output)) {
        continue
      }
      const reads = readsByTurn.get(key)
      if (reads) {
        reads.add(block)
      } else {
        readsByTurn.set(key, new Set([block]))
      }
    }
  }
  const citations = new Map<string, WikiCitation[]>()
  if (readsByTurn.size === 0) {
    return citations
  }
  const toolsByTurn = new Map<string, NativeChatBlock[]>()
  for (const [index, message] of messages.entries()) {
    const key = turnKeys[index]
    if (key === undefined || !readsByTurn.has(key)) {
      continue
    }
    for (const block of message.blocks) {
      if (block.type === 'tool-call' || block.type === 'tool-result') {
        const tools = toolsByTurn.get(key)
        if (tools) {
          tools.push(block)
        } else {
          toolsByTurn.set(key, [block])
        }
      }
    }
  }
  for (const [key, blocks] of toolsByTurn) {
    const pages = new Map<string, WikiCitation>()
    for (const { call, result } of pairToolBlocks(blocks)) {
      if (!call || !result || !readsByTurn.get(key)?.has(result)) {
        continue
      }
      const read = wikiReadPages(call)
      if (read) {
        for (const page of readWikiCitations(result.output, read)) {
          const key = `${page.id}/${page.path}`
          // Read from its top too: the answer rests on the page, not on one part of it.
          if (!pages.has(key) || page.offset === undefined) {
            pages.set(key, page)
          }
        }
      }
    }
    if (pages.size > 0) {
      citations.set(key, [...pages.values()])
    }
  }
  return citations
}
