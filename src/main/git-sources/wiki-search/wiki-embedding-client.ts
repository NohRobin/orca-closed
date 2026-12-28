// The one place wiki text and questions leave this computer: straight to the model address the user
// saved, checked as a company address each time, through no proxy and never after a redirect.
import * as z from 'zod'
import {
  WIKI_MODEL_PRESETS,
  wikiEmbeddingsUrl,
  type WikiModelInput
} from '../../../shared/git-sources/wiki-search-model'
import {
  FetchResponseBodyTooLargeError,
  readFetchResponseBytesWithinLimit
} from '../../../shared/network/fetch-response-body'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { fetchWithPinnedAddresses } from '../../host/pinned-address-fetch'
import { resolveOsTrustCa } from '../../network/node-system-ca'
import {
  isInternalModelUrl,
  systemHostAddresses,
  type HostAddressLookup
} from '../../opencode/provider-guard/internal-model-host'
import { WikiModelError } from './wiki-model-failure'

const MAX_ANSWER_BYTES = 64 * 1024 * 1024
const CERTIFICATE_FAILURE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/

const EmbeddingsAnswer = lazyZodSchema(() =>
  z.object({ data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()) })) })
)

export type EmbedOptions = {
  timeoutMs: number
  signal?: AbortSignal
  resolveHost?: HostAddressLookup
}

export function wikiModelUrl(baseUrl: string): URL {
  const url = wikiEmbeddingsUrl(baseUrl)
  if (!url) {
    throw new WikiModelError('url-invalid')
  }
  if (url.username || url.password) {
    throw new WikiModelError('url-credentials')
  }
  return url
}

/** The addresses the check saw, to connect to nothing else; empty for a name trusted as it is. */
export async function assertInternalWikiModel(
  url: URL,
  resolveHost: HostAddressLookup = systemHostAddresses
): Promise<{ address: string }[]> {
  let seen: readonly string[] = []
  const internal = await isInternalModelUrl(url.href, process.env, async (hostname) => {
    seen = await resolveHost(hostname)
    return seen
  })
  if (!internal) {
    throw new WikiModelError('external-address', url.hostname)
  }
  return seen.map((address) => ({ address }))
}

function failureOfStatus(status: number): WikiModelError {
  const code =
    status >= 300 && status < 400
      ? 'redirect'
      : status === 401 || status === 403
        ? 'auth'
        : status === 404 || status === 405
          ? 'not-found'
          : status === 408 || status === 429
            ? 'busy'
            : status >= 500
              ? 'server'
              : 'rejected'
  return new WikiModelError(code, String(status))
}

/** A unit vector, so a dot product is the cosine; null when it isn't one direction. */
function unitVector(values: readonly number[]): Float32Array<ArrayBuffer> | null {
  const vector = Float32Array.from(values)
  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))
  return Number.isFinite(length) && length > 0 ? vector.map((value) => value / length) : null
}

function vectorsOf(
  bytes: Uint8Array,
  count: number,
  dimensions: number | undefined
): Float32Array<ArrayBuffer>[] {
  let data: z.infer<typeof EmbeddingsAnswer>['data']
  try {
    data = EmbeddingsAnswer.parse(JSON.parse(new TextDecoder().decode(bytes))).data
  } catch {
    throw new WikiModelError('bad-response')
  }
  const byIndex = new Map(data.map(({ index, embedding }) => [index, unitVector(embedding)]))
  const vectors = Array.from({ length: count }, (_, index) => byIndex.get(index))
  const size = vectors[0]?.length
  if (data.length !== count || !size) {
    throw new WikiModelError('bad-response')
  }
  if (dimensions && size !== dimensions) {
    throw new WikiModelError('wrong-dimensions', String(size))
  }
  return vectors.map((vector) => {
    if (vector?.length !== size) {
      throw new WikiModelError('bad-response')
    }
    return vector
  })
}

/** Unit vectors of `texts`, in order. Prefixes are added here and nowhere else. */
export async function embedWikiTexts(
  model: WikiModelInput,
  kind: 'query' | 'document',
  texts: readonly string[],
  { timeoutMs, signal, resolveHost }: EmbedOptions
): Promise<Float32Array<ArrayBuffer>[]> {
  const url = wikiModelUrl(model.baseUrl)
  const addresses = await assertInternalWikiModel(url, resolveHost)
  const prefix = kind === 'query' ? model.queryPrefix : model.documentPrefix
  const body = JSON.stringify({
    model: model.model,
    input: texts.map((text) => prefix + text),
    encoding_format: 'float'
  })
  const deadline = AbortSignal.timeout(timeoutMs)
  try {
    const response = await fetchWithPinnedAddresses(
      url.href,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
          accept: 'application/json',
          'accept-encoding': 'identity',
          ...(model.apiKey ? { authorization: `Bearer ${model.apiKey}` } : {})
        },
        body,
        signal: signal ? AbortSignal.any([deadline, signal]) : deadline
      },
      addresses,
      url.protocol === 'https:' ? resolveOsTrustCa() : undefined
    )
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined)
      throw failureOfStatus(response.status)
    }
    const bytes = await readFetchResponseBytesWithinLimit(response, MAX_ANSWER_BYTES)
    return vectorsOf(bytes, texts.length, WIKI_MODEL_PRESETS[model.preset].dimensions)
  } catch (error) {
    if (error instanceof WikiModelError) {
      throw error
    }
    if (deadline.aborted) {
      throw new WikiModelError('timeout')
    }
    if (error instanceof FetchResponseBodyTooLargeError) {
      throw new WikiModelError('bad-response')
    }
    const code = error instanceof Error && 'code' in error ? String(error.code) : ''
    throw new WikiModelError(CERTIFICATE_FAILURE.test(code) ? 'certificate' : 'network')
  }
}
