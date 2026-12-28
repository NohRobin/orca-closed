// The MCP servers a repository's `.mcp.json` defines, each accepted or refused on its own.
import { BOT_TOOL_NAME_PATTERN, BotToolServerSchema } from '../../shared/bot-tools'
import type { GitSourceItemReason } from '../../shared/git-sources/git-sources'
import {
  agentMcpConfigEntry,
  isOrcaOwnedAgentMcpServer
} from '../../shared/mcp/agent-mcp-config-entry'
import type { GitMcpDefinition } from '../mcp-servers/mcp-git-source-mark'
import { environmentReferenceOf } from '../mcp-servers/mcp-environment-references'
import { isInternalModelUrl } from '../opencode/provider-guard/internal-model-host'

export const MCP_FILE = '.mcp.json'
const MAX_SERVERS = 100

export type SnapshotMcpServer =
  | { name: string; definition: GitMcpDefinition }
  | { name: string; reason: GitSourceItemReason }

/** `null`: the file is there but unreadable, which says nothing about its servers. */
export type SnapshotMcpServers = SnapshotMcpServer[] | null

const SECRET_NAME =
  /token(?!s$)|secret|passw|passphrase|(?:^|[-_])pass$|pwd|credential|authorization|cookie|(?:api|access|private|auth|signing)[-_]?key/i
const SECRET_VALUE =
  /^(?:Bearer|Basic|Token) \S|^(?:gh[opsu]_|github_pat_|glpat-|sk-|xox[abprs]-|AKIA)|^eyJ[\w-]+\.|^[a-f0-9]{40}$|-----BEGIN|:\/\/[^\s/@:]*:[^\s/@]+@/i
const ANY_REFERENCE = /\$\{|\{(?:env|file):/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `values` with each reference replaced, so the rest can be checked as an ordinary definition. */
function withoutReferences(value: unknown): unknown {
  return isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          typeof item === 'string' && environmentReferenceOf(item) ? 'x' : item
        ])
      )
    : value
}

function valuesProblem(values: Record<string, string>): GitSourceItemReason | null {
  for (const [name, value] of Object.entries(values)) {
    if (environmentReferenceOf(value)) {
      continue
    }
    if (ANY_REFERENCE.test(value)) {
      return 'misplaced-variable'
    }
    if (value && (SECRET_NAME.test(name) || SECRET_VALUE.test(value))) {
      return 'literal-secret'
    }
  }
  return null
}

/** Words an agent's process list shows and nothing fills in: neither a secret nor a reference fits. */
function wordsProblem(words: readonly string[]): GitSourceItemReason | null {
  for (const [index, word] of words.entries()) {
    if (ANY_REFERENCE.test(word)) {
      return 'misplaced-variable'
    }
    const [flag = '', inline] = /^-{1,2}[^=]+/.test(word) ? word.split('=', 2) : []
    const value = inline ?? words[index + 1]
    const named = flag && SECRET_NAME.test(flag) && value !== undefined && !value.startsWith('-')
    if (named || SECRET_VALUE.test(word)) {
      return 'literal-secret'
    }
  }
  return null
}

function urlProblem(url: string): GitSourceItemReason | null {
  if (ANY_REFERENCE.test(url)) {
    return 'misplaced-variable'
  }
  const query = URL.parse(url)?.searchParams ?? new URLSearchParams()
  return [...query].some(([name, value]) => SECRET_NAME.test(name) || SECRET_VALUE.test(value))
    ? 'literal-secret'
    : null
}

function definitionOf(name: string, raw: unknown): SnapshotMcpServer {
  if (!BOT_TOOL_NAME_PATTERN.test(name)) {
    return { name, reason: 'bad-name' }
  }
  if (!isRecord(raw)) {
    return { name, reason: 'bad-definition' }
  }
  const url = typeof raw.url === 'string' ? raw.url : ''
  const words = [raw.command, ...(Array.isArray(raw.args) ? raw.args : [])].filter(
    (word) => typeof word === 'string'
  )
  const early = urlProblem(url) ?? wordsProblem(words)
  if (early) {
    return { name, reason: early }
  }
  const checkable = {
    ...raw,
    ...('env' in raw ? { env: withoutReferences(raw.env) } : {}),
    ...('headers' in raw ? { headers: withoutReferences(raw.headers) } : {})
  }
  const values = {
    ...(isRecord(raw.env) ? raw.env : {}),
    ...(isRecord(raw.headers) ? raw.headers : {})
  }
  const strings = Object.fromEntries(
    Object.entries(values).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  )
  const problem = valuesProblem(strings)
  if (problem) {
    return { name, reason: problem }
  }
  const entry = agentMcpConfigEntry(name, checkable, 'mcp-json')
  if (!entry || entry.disabled || isOrcaOwnedAgentMcpServer(entry.server)) {
    return { name, reason: 'bad-definition' }
  }
  const { server } = entry
  const definition: GitMcpDefinition =
    'url' in server
      ? { url: server.url, headers: strings }
      : { command: server.command, args: server.args, env: strings }
  return BotToolServerSchema.safeParse({ name, ...definition }).success
    ? { name, definition }
    : { name, reason: 'bad-definition' }
}

export async function readMcpDefinitions(bytes: Buffer): Promise<SnapshotMcpServers> {
  let servers: unknown
  try {
    const parsed: unknown = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    servers = isRecord(parsed) ? parsed.mcpServers : null
  } catch {
    return null
  }
  if (!isRecord(servers) || Object.keys(servers).length > MAX_SERVERS) {
    return null
  }
  return Promise.all(
    Object.entries(servers).map(async ([name, raw]): Promise<SnapshotMcpServer> => {
      const server = definitionOf(name, raw)
      const external =
        'definition' in server &&
        'url' in server.definition &&
        !(await isInternalModelUrl(server.definition.url, process.env))
      return external ? { name, reason: 'external-address' } : server
    })
  )
}
