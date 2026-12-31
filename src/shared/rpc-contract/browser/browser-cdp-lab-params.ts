import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const page = z.string().min(1)
const element = z.string().regex(/^@e\d+$/)
const value = z
  .string()
  .max(16_384)
  .refine((text) => !text.startsWith('-'))
const key = z.string().regex(/^[A-Za-z0-9]{1,24}$/)

export const BrowserCdpLabAction = lazyZodSchema(() =>
  z.discriminatedUnion('action', [
    z.object({ action: z.literal('status') }).strict(),
    z.object({ page, action: z.literal('snapshot') }).strict(),
    z.object({ page, action: z.literal('click'), element }).strict(),
    z.object({ page, action: z.literal('fill'), element, value }).strict(),
    z.object({ page, action: z.literal('press'), key }).strict(),
    z
      .object({
        page,
        action: z.literal('steps'),
        steps: z
          .array(
            z.discriminatedUnion('op', [
              z.object({ op: z.literal('click'), element }).strict(),
              z.object({ op: z.literal('fill'), element, value }).strict(),
              z.object({ op: z.literal('press'), key }).strict()
            ])
          )
          .min(1)
          .max(32)
          // Anywhere else it would go to whatever the page has focused by then.
          .refine(
            (steps) => steps.every(({ op }, at) => op !== 'press' || steps[at - 1]?.op === 'fill'),
            'press는 바로 앞에서 채운 칸에만 보낼 수 있습니다. fill 다음에 두세요. 실행한 동작은 없습니다.'
          )
      })
      .strict()
  ])
)

export type BrowserCdpLabAction = z.infer<typeof BrowserCdpLabAction>
export type BrowserCdpLabSteps = Extract<BrowserCdpLabAction, { action: 'steps' }>
export type BrowserCdpLabPageAction = Exclude<BrowserCdpLabAction, { action: 'status' | 'steps' }>
