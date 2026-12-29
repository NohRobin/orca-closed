import { tokenizeStartupCommand } from '../../agent-launch/startup/tui-agent-startup-shell'
import { readWikiCitation, type WikiCitation } from '../../git-sources/wiki-citations'
import type {
  NativeChatBlock,
  NativeChatMessage,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../native-chat-types'
import { isCommandToolName } from './native-chat-tool-activity'
import { nativeChatFullCommand } from './native-chat-tool-input-text'
import { pairToolBlocks } from './native-chat-tool-pairs'

function runsWikiRead(call: NativeChatToolCallBlock): boolean {
  if (!isCommandToolName(call.name) || (call.state !== undefined && call.state !== 'completed')) {
    return false
  }
  const command = nativeChatFullCommand(call.input)
  if (!command || !command.includes('wiki')) {
    return false
  }
  return (['posix', 'powershell', 'cmd'] as const).some((shell) => {
    const parsed = tokenizeStartupCommand(
      shell === 'powershell' ? command.replace(/^&\s+/, '') : command,
      shell
    )
    if (
      !parsed.ok ||
      parsed.spans.some((span) => span.unquotedShellSyntax || span.divergesFromShell)
    ) {
      return false
    }
    const [executable, group, action, page, more, offset, extra] = parsed.tokens
    return (
      Boolean(
        executable &&
        (/(?:^|[/\\])orca(?:-dev|-ide)?(?:\.(?:exe|cmd))?$/i.test(executable) ||
          /^(?:\$\{?ORCA_CLI_COMMAND\}?|\$env:ORCA_CLI_COMMAND|%ORCA_CLI_COMMAND%)$/.test(
            executable
          ))
      ) &&
      group === 'wiki' &&
      action === 'read' &&
      Boolean(page && !page.startsWith('-')) &&
      (more === undefined ||
        (more === '--offset' && /^\d+$/.test(offset ?? '') && extra === undefined))
    )
  })
}

export function nativeChatWikiCitationsByTurn(
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[]
): Map<string, WikiCitation[]> {
  const readsByTurn = new Map<string, Map<NativeChatToolResultBlock, WikiCitation>>()
  for (const [index, message] of messages.entries()) {
    const key = turnKeys[index]
    if (key === undefined) {
      continue
    }
    for (const block of message.blocks) {
      if (block.type !== 'tool-result' || block.isError) {
        continue
      }
      const page = readWikiCitation(block.output)
      if (!page) {
        continue
      }
      const reads = readsByTurn.get(key)
      if (reads) {
        reads.set(block, page)
      } else {
        readsByTurn.set(key, new Map([[block, page]]))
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
      const page = result && readsByTurn.get(key)?.get(result)
      if (page && call && runsWikiRead(call)) {
        pages.set(`${page.id}/${page.path}`, page)
      }
    }
    if (pages.size > 0) {
      citations.set(key, [...pages.values()])
    }
  }
  return citations
}
