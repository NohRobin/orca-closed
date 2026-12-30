import {
  tokenizeStartupCommand,
  type AgentStartupShell
} from '../../agent-launch/startup/tui-agent-startup-shell'

const CHAIN_OR_WORD_PART = /"(?:[\\`][^\r\n]|[^"\\`\r\n])*"|'[^'\r\n]*'|\\[^\r\n]|(&&|;|\r?\n)/g
const STDERR_TO_STDOUT = /[ \t]+2>&1$/
const HEAD = /[ \t]*\|[ \t]*head(?:[ \t]+(?:-[0-9]+|-n[ \t]+[0-9]+))?$/
const ORCA_EXECUTABLE = /(?:^|[/\\])orca(?:-dev|-ide)?(?:\.(?:exe|cmd))?$/i
const POSIX_LAUNCHER = /^(?:"\$\{ORCA_CLI_COMMAND:-orca\}"|\$\{ORCA_CLI_COMMAND:-orca\})(?=[ \t])/
const POSIX_ORCA_ASSIGNMENT =
  /^ORCA=(?:"\$\{ORCA_CLI_COMMAND:-orca\}"|\$\{ORCA_CLI_COMMAND:-orca\}|orca|"orca"|'orca')$/
const POSIX_ORCA_VARIABLE = /^(?:"\$(?:ORCA|\{ORCA\})"|\$(?:ORCA|\{ORCA\}))(?=[ \t])/
const ENV_LAUNCHER =
  /^(?:\$ORCA_CLI_COMMAND|\$\{ORCA_CLI_COMMAND\}|\$env:ORCA_CLI_COMMAND|\$\{env:ORCA_CLI_COMMAND\}|%ORCA_CLI_COMMAND%)$/i

function readPage(command: string, shell: AgentStartupShell): string | undefined {
  let read = command.replace(STDERR_TO_STDOUT, '').replace(HEAD, '').replace(STDERR_TO_STDOUT, '')
  if (shell === 'powershell') {
    read = read.replace(/^&[ \t]+/, '')
  } else if (shell === 'cmd') {
    read = read.replace(/^call[ \t]+/i, '')
  } else {
    read = read.replace(POSIX_LAUNCHER, 'orca')
  }
  const parsed = tokenizeStartupCommand(read, shell)
  if (
    !parsed.ok ||
    parsed.spans.some((span) => span.unquotedShellSyntax || span.divergesFromShell)
  ) {
    return undefined
  }
  const [exe, group, action, page, option, offset, extra] = parsed.tokens
  if (
    exe &&
    (ORCA_EXECUTABLE.test(exe) || ENV_LAUNCHER.test(exe)) &&
    group === 'wiki' &&
    action === 'read' &&
    page &&
    !page.startsWith('-') &&
    !parsed.spans[3]?.shellExpands &&
    (option === undefined ||
      (/^--offset=\d+$/.test(option) && offset === undefined) ||
      (option === '--offset' && /^\d+$/.test(offset ?? '') && extra === undefined))
  ) {
    return page
  }
  return undefined
}

/** Every segment must be an Orca read, optionally shortened by head. */
export function nativeChatWikiReadPages(command: string): string[] | null {
  const parts: string[] = []
  let start = 0
  for (const match of command.matchAll(CHAIN_OR_WORD_PART)) {
    if (match[1]) {
      parts.push(command.slice(start, match.index).trim())
      start = match.index + match[0].length
    }
  }
  parts.push(command.slice(start).trim())
  for (const shell of ['posix', 'powershell', 'cmd'] as const) {
    const hasOrcaAlias = shell === 'posix' && POSIX_ORCA_ASSIGNMENT.test(parts[0] ?? '')
    const reads = hasOrcaAlias ? parts.slice(1) : parts
    const pages = reads.map((part) =>
      readPage(hasOrcaAlias ? part.replace(POSIX_ORCA_VARIABLE, 'orca') : part, shell)
    )
    if (pages.length && pages.every((page) => page !== undefined)) {
      return pages
    }
  }
  return null
}
