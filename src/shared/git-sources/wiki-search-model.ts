// The embedding model that finds wiki pages by meaning, and how far this host's index of them is.

export type WikiModelPresetId = 'kure-v3' | 'arctic-ko' | 'custom'

type WikiModelPreset = {
  model: string
  queryPrefix: string
  documentPrefix: string
  dimensions?: number
}

/** Prefixes and sizes from each model's own config_sentence_transformers.json and 1_Pooling. */
export const WIKI_MODEL_PRESETS: Record<WikiModelPresetId, WikiModelPreset> = {
  'kure-v3': {
    model: 'nlpai-lab/KURE-v3',
    queryPrefix: 'query: ',
    documentPrefix: 'passage: ',
    dimensions: 2048
  },
  'arctic-ko': {
    model: 'dragonkue/snowflake-arctic-embed-l-v2.0-ko',
    queryPrefix: 'query: ',
    documentPrefix: '',
    dimensions: 1024
  },
  custom: { model: '', queryPrefix: '', documentPrefix: '' }
}

export type WikiModelSettings = {
  baseUrl: string
  preset: WikiModelPresetId
  /** The name the model server knows the model by. */
  model: string
  /** Sent exactly as written, trailing space included. */
  queryPrefix: string
  documentPrefix: string
}

/** A blank key stands for the saved one of the same address, unless that one is to be forgotten. */
export type WikiModelInput = WikiModelSettings & { apiKey: string; forgetKey?: boolean }

export const WIKI_MODEL_FAILURE_CODES = [
  'url-invalid',
  'url-credentials',
  'external-address',
  'redirect',
  'auth',
  'not-found',
  'rejected',
  'busy',
  'server',
  'network',
  'certificate',
  'timeout',
  'bad-response',
  'wrong-dimensions',
  'settings-unreadable',
  'storage'
] as const
export type WikiModelFailureCode = (typeof WIKI_MODEL_FAILURE_CODES)[number]

export type WikiModelFailure = {
  code: WikiModelFailureCode
  /** A host name, an HTTP status or a vector size; never what was sent or what the server said. */
  detail?: string
}

export type WikiModelCheck = { ok: true; dimensions: number } | ({ ok: false } & WikiModelFailure)

export type WikiIndexStatus = {
  state: 'indexing' | 'ready' | 'waiting'
  /** Sections indexed, of all sections in the downloaded wikis. */
  done: number
  total: number
  /** Why indexing stopped; it goes on by itself at `retryAt`. */
  failure?: WikiModelFailure
  retryAt?: string
}

export type WikiSearchStatus = {
  settings: (WikiModelSettings & { hasApiKey: boolean }) | null
  /** Saved settings that this app can't open. */
  unreadable?: boolean
  /** True when OS encryption is unavailable so the settings/key live in memory for this session only. */
  sessionOnly?: boolean
  index?: WikiIndexStatus
}

/** `http://host:4000`, `…/v1` or the full `…/v1/embeddings`; null when it's none of them. */
export function wikiEmbeddingsUrl(baseUrl: string): URL | null {
  const url = URL.parse(baseUrl.trim())
  if (!url || !/^https?:$/.test(url.protocol) || url.search || url.hash) {
    return null
  }
  const segments = url.pathname.split('/').filter(Boolean)
  if (segments.at(-1) !== 'embeddings') {
    if (!/^v\d+$/.test(segments.at(-1) ?? '')) {
      segments.push('v1')
    }
    segments.push('embeddings')
  }
  url.pathname = `/${segments.join('/')}`
  return url
}

/** A saved key goes only to the address it was saved for. */
export function isSameWikiModelServer(saved: string, baseUrl: string): boolean {
  const url = wikiEmbeddingsUrl(saved)?.href
  return url !== undefined && url === wikiEmbeddingsUrl(baseUrl)?.href
}
