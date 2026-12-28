import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { isAllowedPluginGitUrl } from '../../shared/plugins/installation/plugin-install-lockfile'
import { pluginGitResolveUrlArgs } from '../../shared/plugins/installation/plugin-git-arguments'
import { isSafePluginGitRef } from '../../shared/plugins/installation/plugin-git-install-input'
import {
  isInternalModelUrl,
  type HostAddressLookup
} from '../opencode/provider-guard/internal-model-host'
import { runPluginGit } from '../plugins/installation/plugin-git-process'
import { GitSourceError } from './git-source-error'

const SCP_ADDRESS = /^[^\s@/:]+@([A-Za-z0-9.-]+):([^\s]+)$/

export type GitSourceAddress = { id: string; name: string; url: string; ref: string }

const WIKI_SUFFIX = /\.wiki(?:\.git)?$/i

/** Gitea keeps a repository's wiki in a repository of its own beside it. */
export const wikiAddressOf = (url: string): string => `${url.replace(/\.git$/i, '')}.wiki.git`

export const isWikiAddress = (url: string): boolean =>
  WIKI_SUFFIX.test(url.trim().replace(/\/+$/, ''))

function hostAndPath(url: string): { host: string; path: string } | null {
  const scp = SCP_ADDRESS.exec(url)
  if (scp) {
    return { host: scp[1]!, path: scp[2]! }
  }
  const parsed = URL.parse(url)
  return parsed ? { host: parsed.host, path: parsed.pathname } : null
}

/** The address as registered; `id` depends on it alone, so registering it again finds its installs. */
export function parseGitSourceAddress(
  input: string,
  refInput: string,
  docs?: { folder: string }
): GitSourceAddress {
  // A wiki's own address stands for its repository's, with only the wiki wanted.
  const typed = input.trim().replace(/\/+$/, '').replace(WIKI_SUFFIX, '')
  const parsed = SCP_ADDRESS.test(typed) ? null : URL.parse(typed)
  const web = parsed?.protocol === 'https:' || parsed?.protocol === 'http:'
  if (parsed && (parsed.password || (web && parsed.username))) {
    throw new GitSourceError('url-credentials')
  }
  // The parsed form, so Git reads the same scheme, host and escapes these checks did.
  const url = web ? parsed!.href : typed
  const place = isAllowedPluginGitUrl(url) ? hostAndPath(url) : null
  const segments =
    place?.path
      .replace(/\.git$/, '')
      .split('/')
      .filter(Boolean) ?? []
  if (!place || segments.length === 0 || parsed?.search || parsed?.hash) {
    throw new GitSourceError('url-invalid')
  }
  const ref = refInput.trim()
  if (ref && !isSafePluginGitRef(ref)) {
    throw new GitSourceError('ref-invalid')
  }
  const identity = [place.host.toLowerCase(), ...segments].join('/')
  // A ref can't hold `:`, so a repository's documents never share an id with its wiki.
  const documents = docs ? `:docs:${docs.folder}` : ''
  return {
    id: createHash('sha256').update(`${identity}#${ref}${documents}`).digest('hex').slice(0, 16),
    name: segments.slice(-2).map(decoded).join('/'),
    url,
    ref
  }
}

/** A folder as Git names it, from what people type or paste. */
export function parseDocsFolder(input: string): string {
  const segments = input
    .trim()
    .normalize('NFC')
    .replaceAll('\\', '/')
    .split('/')
    .filter((segment) => segment && segment !== '.')
  // eslint-disable-next-line no-control-regex -- No folder in a repository has these.
  if (segments.some((segment) => segment === '..' || /[\u0000-\u001f]/.test(segment))) {
    throw new GitSourceError('docs-missing', input)
  }
  return segments.join('/')
}

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

async function assertInternalAddress(url: string, resolveHost?: HostAddressLookup): Promise<void> {
  const host = hostAndPath(url)?.host
  if (!host || !(await isInternalModelUrl(`https://${host}`, process.env, resolveHost))) {
    throw new GitSourceError('external-address', host ?? '')
  }
}

/** Refuses an address outside the company network, also after the user's insteadOf rewrites, and
 *  returns the one Git will really use. */
export async function resolveInternalGitAddress(
  url: string,
  resolveHost?: HostAddressLookup
): Promise<string> {
  await assertInternalAddress(url, resolveHost)
  const resolved = await runPluginGit(pluginGitResolveUrlArgs(url), tmpdir())
  if (resolved !== url) {
    if (!isAllowedPluginGitUrl(resolved)) {
      throw new GitSourceError('url-invalid')
    }
    await assertInternalAddress(resolved, resolveHost)
  }
  return resolved
}
