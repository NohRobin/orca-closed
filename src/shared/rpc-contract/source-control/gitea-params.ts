import { z } from 'zod'

import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const GiteaParams = lazyZodSchema(() => {
  const repo = z
    .string()
    .trim()
    .regex(/^(?!\.{1,2}\/)[\w.-]+\/(?!\.{1,2}$)[\w.-]+$/, 'Expected --repo OWNER/REPO')
  const number = z.number().int().positive()
  const text = z.string().trim().min(1)
  const body = z.string().refine((value) => value.trim().length > 0, 'A comment cannot be blank')
  return z.discriminatedUnion('operation', [
    z.object({
      operation: z.enum(['pr list', 'issue list']),
      repo,
      state: z.enum(['open', 'closed', 'all']).default('open'),
      page: number.default(1),
      limit: number.max(50).default(20)
    }),
    z.object({ operation: z.enum(['pr view', 'issue view', 'pr checks']), repo, number }),
    z.object({ operation: z.enum(['pr comment', 'issue comment']), repo, number, body }),
    z.object({
      operation: z.literal('pr create'),
      repo,
      head: text,
      base: text,
      title: text,
      body: z.string().optional()
    }),
    z.object({
      operation: z.literal('status'),
      repo,
      sha: z.string().regex(/^[a-f0-9]{7,64}$/i, 'Expected a commit SHA')
    })
  ])
})
export type GiteaRequest = z.output<typeof GiteaParams>
