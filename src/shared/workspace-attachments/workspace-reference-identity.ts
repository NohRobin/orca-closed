import { getTaskSourceCacheScope } from '../work-items/task-source-context'
import type { WorkspaceAttachment } from '../worktree/types'

export type WorkspaceReferenceQuery =
  | { kind: 'url'; identity: string }
  | { kind: 'issue-url'; route: string }
  | { kind: 'issue-key'; identifier: string }

function referenceUrl(input: string): URL {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new Error('Expected a full reference URL (https://…).')
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Reference URLs must use HTTP or HTTPS and must not contain credentials.')
  }
  url.search = ''
  url.hash = ''
  url.pathname = url.pathname.replace(/\/+$/, '')
  return url
}

function numberedReference(
  url: URL,
  provider: WorkspaceAttachment['provider'],
  type: WorkspaceAttachment['type'],
  path: string,
  rawNumber: string
): WorkspaceAttachment {
  const number = Number(rawNumber)
  if (!Number.isSafeInteger(number) || number <= 0) {
    throw new Error('Reference numbers must be positive safe integers.')
  }
  url.pathname = `${path}/${number}`
  return { provider, type, number, url: url.href }
}

export function parseWorkspaceReferenceUrl(
  input: string,
  providerHint?: WorkspaceAttachment['provider']
): WorkspaceAttachment {
  const url = referenceUrl(input)
  const item = parseReferenceRoute(url, providerHint)
  if (providerHint && item.provider !== providerHint) {
    throw new Error('The reference URL does not match its provider.')
  }
  return item
}

function parseReferenceRoute(
  url: URL,
  providerHint: WorkspaceAttachment['provider'] | undefined
): WorkspaceAttachment {
  const gitea = /^(\/[^/]+\/[^/]+)\/(pulls|issues)\/(\d+)(?:\/.*)?$/.exec(url.pathname)
  if (gitea && (!providerHint || providerHint === 'gitea')) {
    return numberedReference(
      url,
      'gitea',
      gitea[2] === 'issues' ? 'issue' : 'pr',
      `${gitea[1]}/${gitea[2]}`,
      gitea[3]
    )
  }
  throw new Error(
    'Unsupported reference URL. Use a Gitea PR or issue URL (/owner/repo/pulls/N or /owner/repo/issues/N).'
  )
}

export function getWorkspaceReferenceIdentifier(item: WorkspaceAttachment): string | undefined {
  return item.identifier ?? item.linearIdentifier ?? item.jiraIdentifier
}

/** Provider-proven external identity, or undefined when the source cannot be proven. */
export function getProvenWorkspaceReferenceIdentity(item: WorkspaceAttachment): string | undefined {
  if (item.url) {
    try {
      const parsed = parseWorkspaceReferenceUrl(item.url, item.provider)
      const identifier = getWorkspaceReferenceIdentifier(item)
      if (
        parsed.provider === item.provider &&
        parsed.type === item.type &&
        (parsed.identifier
          ? parsed.identifier === identifier?.toUpperCase()
          : parsed.number === item.number)
      ) {
        const url = new URL(parsed.url!)
        const path = parsed.provider === 'gitea' ? url.pathname.toLowerCase() : url.pathname
        return JSON.stringify([parsed.provider, parsed.type, url.host, path])
      }
    } catch {
      // Legacy links without a provable source remain removable by their opaque key.
    }
  }
  return undefined
}

export function getWorkspaceReferenceIdentity(item: WorkspaceAttachment): string {
  return (
    getProvenWorkspaceReferenceIdentity(item) ??
    JSON.stringify([
      'legacy',
      item.provider,
      item.type,
      getWorkspaceReferenceIdentifier(item) ?? item.number,
      item.taskSourceContext ? getTaskSourceCacheScope(item.taskSourceContext) : '',
      item.repoId ?? '',
      item.url ?? ''
    ])
  )
}

export function parseWorkspaceReferenceQuery(input: string): WorkspaceReferenceQuery {
  const value = input.trim()
  return {
    kind: 'url',
    identity: getWorkspaceReferenceIdentity(parseWorkspaceReferenceUrl(value))
  }
}

export function matchesWorkspaceReferenceQuery(
  item: WorkspaceAttachment,
  query: WorkspaceReferenceQuery
): boolean {
  if (query.kind === 'url') {
    return getWorkspaceReferenceIdentity(item) === query.identity
  }
  if (query.kind === 'issue-key') {
    return (
      item.type === 'issue' &&
      getWorkspaceReferenceIdentifier(item)?.toUpperCase() === query.identifier
    )
  }
  return false
}
