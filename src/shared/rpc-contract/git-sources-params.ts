import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const SourceId = lazyZodSchema(() =>
  z.string().regex(/^[a-f0-9]{16}$/, 'Name a repository by its id')
)
const ItemKind = lazyZodSchema(() => z.enum(['skill', 'mcp']))
const ItemName = lazyZodSchema(() => z.string().min(1).max(128))
const Token = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))

export const GitSourcesList = lazyZodSchema(() => z.object({}))

export const GitSourcesAdd = lazyZodSchema(() =>
  z.strictObject({
    url: z.string().trim().min(1).max(2048),
    ref: z.string().trim().max(255).default(''),
    parts: z.strictObject({ skills: z.boolean(), mcp: z.boolean(), wiki: z.boolean() }),
    /** Reads the repository's own Markdown files instead of its wiki; an empty folder is all of it. */
    docs: z.strictObject({ folder: z.string().trim().max(1024) }).optional()
  })
)

export const GitSourcesTarget = lazyZodSchema(() => z.strictObject({ id: SourceId }))

export const GitSourcesReview = lazyZodSchema(() =>
  z.strictObject({ id: SourceId, kind: ItemKind, name: ItemName })
)

export const GitSourcesWikiSearch = lazyZodSchema(() =>
  z.strictObject({
    query: z.string().trim().min(1).max(4000),
    /** Also finds the part of each page that matched, for the app to show; agents have no use for it. */
    places: z.boolean().optional()
  })
)

export const GitSourcesWikiPage = lazyZodSchema(() =>
  z.strictObject({ id: SourceId, path: z.string().min(1).max(4096) })
)

export const GitSourcesWikiImage = lazyZodSchema(() =>
  z.strictObject({
    id: SourceId,
    version: z.string().regex(/^r-[a-f0-9]{16}$/),
    path: z.string().min(1).max(4096),
    offset: z.number().int().nonnegative()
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
