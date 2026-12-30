import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const BrowserCdpLabAction = lazyZodSchema(() =>
  z.discriminatedUnion('action', [
    z.object({ action: z.literal('status') }).strict(),
    z.object({ page: z.string().min(1), action: z.literal('snapshot') }).strict(),
    z
      .object({
        page: z.string().min(1),
        action: z.literal('click'),
        element: z.string().regex(/^@e\d+$/)
      })
      .strict(),
    z
      .object({
        page: z.string().min(1),
        action: z.literal('fill'),
        element: z.string().regex(/^@e\d+$/),
        value: z
          .string()
          .max(16_384)
          .refine((value) => !value.startsWith('-'))
      })
      .strict(),
    z
      .object({
        page: z.string().min(1),
        action: z.literal('press'),
        key: z.string().regex(/^[A-Za-z0-9]{1,24}$/)
      })
      .strict()
  ])
)

export type BrowserCdpLabAction = z.infer<typeof BrowserCdpLabAction>
export type BrowserCdpLabPageAction = Exclude<BrowserCdpLabAction, { action: 'status' }>
