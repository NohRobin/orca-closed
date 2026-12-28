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
    parts: z.strictObject({ skills: z.boolean(), mcp: z.boolean() })
  })
)

export const GitSourcesTarget = lazyZodSchema(() => z.strictObject({ id: SourceId }))

export const GitSourcesReview = lazyZodSchema(() =>
  z.strictObject({ id: SourceId, kind: ItemKind, name: ItemName })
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
