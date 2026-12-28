import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const SourceId = lazyZodSchema(() =>
  z.string().regex(/^[a-f0-9]{16}$/, 'Name a repository by its id')
)
const WikiVersion = lazyZodSchema(() => z.string().regex(/^r-[a-f0-9]{16}$/))
const ItemKind = lazyZodSchema(() => z.enum(['skill', 'mcp']))
const ItemName = lazyZodSchema(() => z.string().min(1).max(128))
const Token = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))

export const GitSourcesList = lazyZodSchema(() => z.object({}))

export const GitSourcesAdd = lazyZodSchema(() =>
  z.strictObject({
    url: z.string().trim().min(1).max(2048),
    ref: z.string().trim().max(255).default(''),
    parts: z.strictObject({ skills: z.boolean(), mcp: z.boolean(), wiki: z.boolean() })
  })
)

export const GitSourcesTarget = lazyZodSchema(() => z.strictObject({ id: SourceId }))

export const GitSourcesReview = lazyZodSchema(() =>
  z.strictObject({ id: SourceId, kind: ItemKind, name: ItemName })
)

export const GitSourcesWikiSearch = lazyZodSchema(() =>
  z.strictObject({
    query: z.string().trim().min(1).max(4000),
    /** Also says where each page is, for the app to open; agents have no use for it. */
    places: z.boolean().optional()
  })
)

export const GitSourcesWikiPage = lazyZodSchema(() =>
  z.strictObject({ id: SourceId, path: z.string().min(1).max(4096) })
)

export const GitSourcesWikiImage = lazyZodSchema(() =>
  z.strictObject({
    id: SourceId,
    version: WikiVersion,
    path: z.string().min(1).max(4096)
  })
)

export const GitSourcesWikiGraph = lazyZodSchema(() =>
  z.strictObject({ id: SourceId, version: WikiVersion })
)

export const GitSourcesWikiRelations = lazyZodSchema(() =>
  z.strictObject({
    id: SourceId,
    version: WikiVersion,
    path: z.string().min(1).max(4096),
    includeSimilar: z.boolean()
  })
)

const Prefix = lazyZodSchema(() => z.string().max(500))

/** Prefixes keep their trailing space: a model reads `query: ` and `query:` differently. */
export const GitSourcesWikiModel = lazyZodSchema(() =>
  z.strictObject({
    baseUrl: z.string().trim().min(1).max(2048),
    preset: z.enum(['kure-v3', 'arctic-ko', 'custom']),
    model: z.string().trim().min(1).max(256),
    queryPrefix: Prefix,
    documentPrefix: Prefix,
    apiKey: z.string().trim().max(4096),
    forgetKey: z.boolean().optional()
  })
)

export const GitSourcesWikiRead = lazyZodSchema(() =>
  z.strictObject({
    page: z.string().trim().min(1).max(1024),
    offset: z.number().int().nonnegative().default(0)
  })
)

// Each token names the content the user saw, so an item that changed since is refused.
export const GitSourcesApply = lazyZodSchema(() =>
  z.strictObject({
    id: SourceId,
    items: z
      .array(z.strictObject({ kind: ItemKind, name: ItemName, token: Token }))
      .min(1)
      .max(512)
  })
)
