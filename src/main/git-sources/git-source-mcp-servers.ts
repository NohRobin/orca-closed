import { randomUUID } from 'node:crypto'
import type { BotToolServer } from '../../shared/bot-tools'
import type {
  GitSourceChange,
  GitSourceFileReview,
  GitSourceItemReason
} from '../../shared/git-sources/git-sources'
import { newBotToolCredentialId } from '../bots/bot-tool-credentials'
import type { BotToolNewCredential } from '../bots/bot-tools-file'
import { classifyAddedBotTool } from '../bots/tool-oauth/bot-tool-owned-sign-in'
import {
  ENVIRONMENT_HEADER_SOURCE,
  environmentReferenceOf
} from '../mcp-servers/mcp-environment-references'
import {
  gitSourceMarkOf,
  type GitMcpDefinition,
  type GitSourceMark
} from '../mcp-servers/mcp-git-source-mark'
import { changeHostEntries, readHostEntries, type HostEntry } from '../mcp-servers/mcp-host-list'
import { mcpHostListFolder } from '../mcp-servers/mcp-host-list-folder'
import { reviewText } from './git-source-file-review'
import { plannedGitItem, type PlannedGitItem } from './git-source-item'
import {
  MCP_FILE,
  type SnapshotMcpServer,
  type SnapshotMcpServers
} from './git-source-mcp-definitions'

export type McpServersOnHost = {
  entries: HostEntry[]
  /** Servers the user set up inside an agent, which the same name from Orca would hide. */
  agentServerNames: ReadonlySet<string>
}

export const readHostMcpEntries = async (): Promise<HostEntry[]> =>
  (await readHostEntries(mcpHostListFolder())).entries

/** Keys in one order, so a reordered `.mcp.json` is no change. */
function definitionText(definition: GitMcpDefinition): string {
  const sorted = (values: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(values).sort(([left], [right]) => (left < right ? -1 : 1)))
  return JSON.stringify(
    'url' in definition
      ? { url: definition.url, headers: sorted(definition.headers) }
      : { command: definition.command, args: definition.args, env: sorted(definition.env) },
    null,
    2
  )
}

const sameDefinition = (left: GitMcpDefinition, right: GitMcpDefinition): boolean =>
  definitionText(left) === definitionText(right)

/** Whether the entry is no longer what was approved. Headers sit in the credential store, which only
 *  Orca writes, and Orca refuses to edit them on a marked entry. */
function isEdited({ server }: HostEntry, { server: name, definition }: GitSourceMark): boolean {
  if (server.name !== name) {
    return true
  }
  const now: GitMcpDefinition =
    'url' in server
      ? { url: server.url, headers: 'url' in definition ? definition.headers : {} }
      : { command: server.command, args: server.args, env: server.env ?? {} }
  return !sameDefinition(now, definition)
}

type Standing = { change: GitSourceChange; reason?: GitSourceItemReason }

function standingOf(
  offered: SnapshotMcpServer | undefined,
  installed: { entry: HostEntry; mark: GitSourceMark } | undefined,
  onHost: McpServersOnHost,
  fileUnreadable: boolean
): Standing {
  if (offered && 'reason' in offered) {
    return { change: 'invalid', reason: offered.reason }
  }
  if (installed) {
    if (isEdited(installed.entry, installed.mark)) {
      return { change: 'skipped', reason: offered ? 'edited' : 'edited-and-removed' }
    }
    if (!offered) {
      return { change: fileUnreadable ? 'current' : 'remove' }
    }
    const same = sameDefinition(offered.definition, installed.mark.definition)
    return { change: same ? 'current' : 'update' }
  }
  const taken =
    onHost.agentServerNames.has(offered!.name) ||
    onHost.entries.some(({ server }) => server.name === offered!.name)
  return taken ? { change: 'skipped', reason: 'name-taken' } : { change: 'add' }
}

function missingVariables(definition: GitMcpDefinition): string[] {
  const values = Object.values('url' in definition ? definition.headers : definition.env)
  const names = values.flatMap((value) => environmentReferenceOf(value) ?? [])
  return [...new Set(names)].filter((name) => !process.env[name])
}

/** The entry's server, and what the credential store holds for it. */
async function serverToStore(
  name: string,
  definition: GitMcpDefinition,
  previous: HostEntry | undefined
): Promise<{ server: BotToolServer; credentials?: ReadonlyMap<string, BotToolNewCredential> }> {
  if (!('url' in definition)) {
    return { server: { name, ...definition } }
  }
  const { url, headers } = definition
  if (Object.keys(headers).length === 0) {
    const { server, signIn } = await classifyAddedBotTool({ name, url })
    return { server, ...(signIn ? { credentials: signIn } : {}) }
  }
  const before = previous && gitSourceMarkOf(previous.extras)?.definition
  // The same id keeps a running chat's relay address working; a sign-in's id can't hold headers.
  const reusable =
    before && 'url' in before && Object.keys(before.headers).length > 0 && 'url' in previous.server
      ? previous.server.credential
      : undefined
  const credential = reusable ?? newBotToolCredentialId()
  return {
    server: { name, url, credential },
    credentials: new Map([[credential, { url, headers, source: ENVIRONMENT_HEADER_SOURCE }]])
  }
}

/** The list changed between the plan and the write. */
class ListChanged extends Error {}

async function write(
  mark: Omit<GitSourceMark, 'definition'>,
  definition: GitMcpDefinition | null,
  planned: HostEntry | undefined
): Promise<Awaited<ReturnType<PlannedGitItem['apply']>>> {
  const stored = definition ? await serverToStore(mark.server, definition, planned) : null
  const asPlanned = (entry: HostEntry): boolean =>
    JSON.stringify([entry.server, entry.extras]) ===
    JSON.stringify([planned?.server, planned?.extras])
  try {
    await changeHostEntries(
      mcpHostListFolder(),
      (entries) => {
        const current = planned && entries.find(({ id }) => id === planned.id)
        const taken = entries.some(
          (entry) => entry !== current && entry.server.name === mark.server
        )
        if ((planned && (!current || !asPlanned(current))) || (stored && taken)) {
          throw new ListChanged()
        }
        if (!stored) {
          return entries.filter((entry) => entry !== current)
        }
        const gitSource = { ...mark, definition: definition! }
        if (!current) {
          const id = randomUUID()
          return [...entries, { id, server: stored.server, extras: { id, gitSource } }]
        }
        // As an edit to a URL does: one process per agent is only for a command.
        const { sharedProcess, ...extras } = current.extras
        const shared =
          'url' in stored.server || sharedProcess === undefined ? {} : { sharedProcess }
        const next = {
          ...current,
          server: stored.server,
          extras: { ...extras, ...shared, gitSource }
        }
        return entries.map((entry) => (entry === current ? next : entry))
      },
      stored?.credentials ? { credentials: stored.credentials } : {}
    )
  } catch (error) {
    if (error instanceof ListChanged) {
      return { outcome: 'skipped', reason: 'stale' }
    }
    throw error
  }
  return { outcome: stored ? (planned ? 'updated' : 'added') : 'removed' }
}

function review(
  before: GitMcpDefinition | null,
  after: GitMcpDefinition | null
): GitSourceFileReview[] {
  const text = (definition: GitMcpDefinition | null): string =>
    definition ? `${definitionText(definition)}\n` : ''
  return [
    {
      path: MCP_FILE,
      status: before ? (after ? 'changed' : 'removed') : 'added',
      executable: Boolean(after && 'command' in after),
      lines: reviewText(text(before), text(after)),
      truncated: false
    }
  ]
}

const detailOf = (definition: GitMcpDefinition): string =>
  'url' in definition ? definition.url : [definition.command, ...definition.args].join(' ')

/** Every MCP server of the repository or added from it, against the host's list. */
export function planGitSourceMcpServers(
  source: { id: string; name: string },
  servers: SnapshotMcpServers,
  onHost: McpServersOnHost
): PlannedGitItem[] {
  const installed = new Map(
    onHost.entries.flatMap((entry) => {
      const mark = gitSourceMarkOf(entry.extras)
      return mark?.source === source.id ? [[mark.server, { entry, mark }] as const] : []
    })
  )
  const offered = new Map((servers ?? []).map((server) => [server.name, server]))
  const items = [...new Set([...offered.keys(), ...installed.keys()])].sort().map((name) => {
    const server = offered.get(name)
    const present = installed.get(name)
    const definition = server && 'definition' in server ? server.definition : null
    const before = present?.mark.definition ?? null
    const shown = definition ?? before
    const missingEnv = definition ? missingVariables(definition) : []
    return plannedGitItem(
      {
        kind: 'mcp',
        name,
        ...standingOf(server, present, onHost, servers === null),
        detail: shown ? detailOf(shown) : '',
        ...(missingEnv.length > 0 ? { missingEnv } : {}),
        current: before && definitionText(before),
        incoming: definition && definitionText(definition)
      },
      {
        review: async () => review(before, definition),
        apply: () =>
          write({ source: source.id, name: source.name, server: name }, definition, present?.entry)
      }
    )
  })
  if (servers !== null) {
    return items
  }
  const file = plannedGitItem(
    {
      kind: 'mcp',
      name: MCP_FILE,
      change: 'invalid',
      reason: 'unreadable',
      detail: '',
      current: null,
      incoming: null
    },
    { review: async () => [], apply: async () => ({ outcome: 'skipped' }) }
  )
  return [file, ...items]
}

/** Takes out what this repository added, except entries changed since outside Orca's own switches. */
export async function removeGitSourceMcpServers(sourceId: string): Promise<void> {
  const ours = (entry: HostEntry): GitSourceMark | null => {
    const mark = gitSourceMarkOf(entry.extras)
    return mark?.source === sourceId ? mark : null
  }
  if (!(await readHostMcpEntries()).some(ours)) {
    return
  }
  await changeHostEntries(mcpHostListFolder(), (entries) =>
    entries.flatMap((entry) => {
      const mark = ours(entry)
      if (!mark) {
        return [entry]
      }
      // Without its mark, an entry the user changed is an ordinary one of theirs.
      const { gitSource: _gitSource, ...extras } = entry.extras
      return isEdited(entry, mark) ? [{ ...entry, extras }] : []
    })
  )
}
