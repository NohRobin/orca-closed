// The team wikis a host has downloaded, as the Wiki page reads them (`gitSources.wiki.*`).
import type {
  GitWikiListed,
  GitWikiPageView,
  GitWikiSearchResult,
  WikiGraph,
  WikiRelation
} from '../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'

export async function listWikis(target: RuntimeClientTarget): Promise<GitWikiListed[]> {
  return (await callRuntimeRpc<{ wikis: GitWikiListed[] }>(target, 'gitSources.wiki.list', {}))
    .wikis
}

export const readWikiPage = (
  target: RuntimeClientTarget,
  id: string,
  path: string
): Promise<GitWikiPageView> => callRuntimeRpc(target, 'gitSources.wiki.page', { id, path })

export const searchWikis = (
  target: RuntimeClientTarget,
  query: string
): Promise<GitWikiSearchResult> =>
  callRuntimeRpc(target, 'gitSources.wiki.search', { query, places: true })

export const readWikiImage = (
  target: RuntimeClientTarget,
  id: string,
  version: string,
  path: string
): Promise<string | null> => callRuntimeRpc(target, 'gitSources.wiki.image', { id, version, path })

export function openWikiWeb(url: string): void {
  const parsed = URL.parse(url)
  if (parsed && /^https?:$/.test(parsed.protocol) && !parsed.username && !parsed.password) {
    void window.api.shell.openUrl(parsed.href).catch(() => undefined)
  }
}

export const readWikiGraph = (
  target: RuntimeClientTarget,
  id: string,
  version: string
): Promise<WikiGraph | null> => callRuntimeRpc(target, 'gitSources.wiki.graph', { id, version })

export const readWikiRelations = (
  target: RuntimeClientTarget,
  id: string,
  version: string,
  path: string,
  includeSimilar: boolean
): Promise<WikiRelation[] | null> =>
  callRuntimeRpc(target, 'gitSources.wiki.relations', { id, version, path, includeSimilar })
