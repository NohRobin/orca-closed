// `gitSources` of the administrator's managed-settings.json: the repositories a new user starts with.
import * as z from 'zod'
import type { GitSourceParts } from '../../shared/git-sources/git-sources'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { readOrcaManagedSettings } from '../agent-launch/installation/agent-installer-settings'
import { partsForAddress } from './git-source-download'
import { parseGitSourceAddress, type GitSourceAddress } from './git-source-address'
import { GitSourceError } from './git-source-error'

export type DefaultGitSource = GitSourceAddress & { key: string; parts: GitSourceParts }

const ManagedSettings = lazyZodSchema(() => z.object({ gitSources: z.array(z.unknown()) }))

const Entry = lazyZodSchema(() =>
  z.object({
    key: z.string().regex(/^[A-Za-z0-9][\w.-]{0,63}$/),
    url: z.string().trim().min(1).max(2048),
    branch: z.string().max(255).default(''),
    parts: z
      .array(z.enum(['skills', 'mcp', 'wiki']))
      .min(1)
      .default(['skills', 'mcp', 'wiki'])
  })
)

function parseEntry(value: unknown): DefaultGitSource {
  const { key, url, branch, parts } = Entry.parse(value)
  return {
    ...parseGitSourceAddress(url, branch),
    key,
    parts: partsForAddress(url, {
      skills: parts.includes('skills'),
      mcp: parts.includes('mcp'),
      wiki: parts.includes('wiki')
    })
  }
}

const eitherOf = (one: GitSourceParts, other: GitSourceParts): GitSourceParts => ({
  skills: one.skills || other.skills,
  mcp: one.mcp || other.mcp,
  wiki: one.wiki || other.wiki
})

/** The usable entries, none when the file is absent or broken. Entries are never logged: a refused
 *  address can hold a password. */
export async function readDefaultGitSources(
  settings: () => Promise<unknown> = readOrcaManagedSettings
): Promise<DefaultGitSource[]> {
  const parsed = ManagedSettings.safeParse(await settings())
  const entries: DefaultGitSource[] = []
  for (const [index, value] of (parsed.data?.gitSources ?? []).entries()) {
    try {
      const entry = parseEntry(value)
      if (entries.some(({ key }) => key === entry.key)) {
        throw new GitSourceError('already-registered')
      }
      const same = entries.find(({ id }) => id === entry.id)
      if (same) {
        same.parts = eitherOf(same.parts, entry.parts)
      } else {
        entries.push(entry)
      }
    } catch (error) {
      const code = error instanceof GitSourceError ? error.code : 'invalid'
      console.warn(
        `[git-sources] skipped entry ${index + 1} of gitSources in the managed settings:`,
        code
      )
    }
  }
  return entries
}
