// Team Git repositories a host pulls skills, MCP servers and wiki pages from. A refresh only downloads and
// compares; what runs on the computer changes only by an approved apply; wiki pages are read-only material and need none.

import type { WikiDocs } from './wiki-links'

export type GitSourceItemKind = 'skill' | 'mcp'

export type GitSourceParts = { skills: boolean; mcp: boolean; wiki: boolean }

/** Starts the `plugin.key` of a listed MCP server that a repository added; its id follows. */
export const GIT_SOURCE_SERVER_KEY_PREFIX = 'git-source:'

/** What applying the item would do; `skipped` and `invalid` never apply. */
export type GitSourceChange = 'add' | 'update' | 'remove' | 'current' | 'skipped' | 'invalid'

export const GIT_SOURCE_ITEM_REASONS = [
  // skipped
  'edited',
  'edited-and-removed',
  'name-taken',
  // invalid
  'link',
  'unsafe-path',
  'too-large',
  'bad-name',
  'name-mismatch',
  'no-skill-file',
  'no-metadata',
  'unreadable',
  'bad-definition',
  'literal-secret',
  'misplaced-variable',
  'external-address'
] as const
export type GitSourceItemReason = (typeof GIT_SOURCE_ITEM_REASONS)[number]

export type GitSourceItem = {
  kind: GitSourceItemKind
  name: string
  change: GitSourceChange
  reason?: GitSourceItemReason
  /** A skill's description, or an MCP server's URL or command line. */
  detail: string
  /** Environment variables an MCP server reads that this computer doesn't have. */
  missingEnv?: string[]
  /** Names the exact content the user reviews; an apply with an older one is refused. */
  token: string
}

export const GIT_SOURCE_ERROR_CODES = [
  'url-invalid',
  'url-credentials',
  'ref-invalid',
  'ref-missing',
  'docs-missing',
  'external-address',
  'already-registered',
  'not-registered',
  'access',
  'network',
  'too-large',
  'state-unreadable',
  'failed'
] as const
export type GitSourceErrorCode = (typeof GIT_SOURCE_ERROR_CODES)[number]

/** The RPC error code of a refused gitSources call, whose message then holds the detail. */
export const GIT_SOURCE_RPC_ERROR_PREFIX = 'git_source_'

/** One download's standing: the last good copy stays in use while `error` is set. */
export type GitSourceFetchState = {
  commit?: string
  refreshedAt?: string
  error?: { code: GitSourceErrorCode; detail: string; at: string }
}

type GitSourceWikiPages = { count: number; names: string[] }

/** What the last refresh changed among a wiki's pages, by title. */
export type GitSourceWikiChanges = {
  added: GitSourceWikiPages
  changed: GitSourceWikiPages
  removed: GitSourceWikiPages
}

/** A page or image a download had no room for or can't show. */
export type GitSourceLeftOut = {
  path: string
  /** `file-size`: too large by itself; `limit`: more than fits in all; `format`: not a picture Orca can show. */
  reason: 'file-size' | 'limit' | 'format'
}

/** Everything left out by number, and some of it by name. */
export type GitSourceLeftOuts = {
  pages: number
  /** Of the pages, those too large by themselves; absent from an older download. */
  oversizedPages?: number
  images: number
  files: GitSourceLeftOut[]
}

export type GitSourceWikiState = GitSourceFetchState & {
  pageCount: number
  leftOut?: GitSourceLeftOuts
  changes?: GitSourceWikiChanges
  /** Why agents don't have the skill that finds wiki pages. */
  skillProblem?: GitSourceItemReason | 'missing'
}

export type GitSourceOutcome = 'added' | 'updated' | 'removed' | 'skipped' | 'failed'

export type GitSourceApplyResult = {
  kind: GitSourceItemKind
  name: string
  outcome: GitSourceOutcome
  /** `stale`: the content changed after the review. */
  reason?: GitSourceItemReason | 'stale' | 'partial'
  detail?: string
}

export type GitSourceView = {
  id: string
  name: string
  url: string
  ref: string
  parts: GitSourceParts
  /** The pages are the repository's own Markdown files in this folder; `parts.wiki` is then true. */
  docs?: { folder: string; revision?: WikiDocs['revision'] }
  repository: GitSourceFetchState
  wiki: GitSourceWikiState
  items: GitSourceItem[]
  lastApply?: { at: string; results: GitSourceApplyResult[] }
}

/** Registered for the user and still being downloaded, or never got that far. */
export const isFirstGitDownload = ({
  parts,
  repository,
  wiki
}: Pick<GitSourceView, 'parts'> & Record<'repository' | 'wiki', GitSourceFetchState>): boolean =>
  [...(parts.skills || parts.mcp ? [repository] : []), ...(parts.wiki ? [wiki] : [])].every(
    ({ refreshedAt, error }) => !refreshedAt && !error
  )

export type GitSourceDiffLine = { type: 'context' | 'added' | 'removed' | 'gap'; text: string }

export type GitSourceFileReview = {
  path: string
  status: 'added' | 'changed' | 'removed'
  executable: boolean
  /** Null for a binary file, which has no lines to show. */
  lines: GitSourceDiffLine[] | null
  truncated: boolean
}

export type GitSourceReview = { token: string; files: GitSourceFileReview[] }
