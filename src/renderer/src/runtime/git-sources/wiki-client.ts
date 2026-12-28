// The team wikis a host has downloaded, as the Wiki page reads them (`gitSources.wiki.*`).
import type {
  WikiImagePart,
  GitWikiListed,
  GitWikiPageView,
  GitWikiSearchResult
} from '../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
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

/** A picture's address for an `img`, read part by part; null once `signal` stops it or it's gone. */
export async function readWikiImage(
  target: RuntimeClientTarget,
  image: { id: string; version: string; path: string },
  signal: AbortSignal
): Promise<string | null> {
  const parts: string[] = []
  for (let offset = 0; ;) {
    const part: WikiImagePart | null = await callRuntimeRpc(target, 'gitSources.wiki.image', {
      ...image,
      offset
    })
    if (!part?.data || signal.aborted) {
      return null
    }
    parts.push(part.data)
    offset += atob(part.data).length
    if (offset < part.size) {
      continue
    }
    // A drawing's address must not share the app's origin, wherever it might get opened.
    return part.mime === 'image/svg+xml'
      ? `data:${part.mime};base64,${parts.join('')}`
      : URL.createObjectURL(
          new Blob(
            parts.map((data) => Uint8Array.from(atob(data), (char) => char.charCodeAt(0))),
            { type: part.mime }
          )
        )
  }
}

export function openWikiWeb(url: string): void {
  const parsed = URL.parse(url)
  if (parsed && /^https?:$/.test(parsed.protocol) && !parsed.username && !parsed.password) {
    openAppHttpLink(parsed.href, { destination: 'system', localSource: true })
  }
}
