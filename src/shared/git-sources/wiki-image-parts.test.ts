import { expect, it, vi } from 'vitest'
import { joinWikiImage } from './wiki-image-parts'

const PART = 393_216
const bytes = Buffer.alloc(PART + 5, 'picture')
const data = (from: number): string => bytes.subarray(from, from + PART).toString('base64')
const good = (offset: number) => ({
  mime: 'image/png' as const,
  size: bytes.length,
  data: data(offset)
})

it('joins the parts of a picture', async () => {
  const image = await joinWikiImage(async (offset) => good(offset))
  expect(image?.mime).toBe('image/png')
  expect(Buffer.from(image!.parts.join(''), 'base64').equals(bytes)).toBe(true)
  expect(await joinWikiImage(async (offset) => (offset ? null : good(0)))).toBeNull()
})

it.each<[string, object, number]>([
  ['another type', { mime: 'text/html' }, 1],
  ['a size past the limit', { size: 5 * 1024 * 1024 + 1 }, 1],
  ['no size', { size: undefined }, 1],
  ['no bytes', { data: '' }, 1],
  ['fewer bytes than asked', { data: 'AAAA' }, 1],
  ['text that is not base64', { data: '*'.repeat(524_288) }, 1]
])('refuses %s at the first part', async (_name, change, calls) => {
  const read = vi.fn(async (offset: number) => ({ ...good(offset), ...change }))
  await expect(joinWikiImage(read)).rejects.toThrow()
  expect(read).toHaveBeenCalledTimes(calls)
})

it.each([{ mime: 'image/svg+xml' as const }, { size: PART + 6 }])(
  'refuses a picture that changes on the way: %o',
  async (change) => {
    await expect(
      joinWikiImage(async (offset) => ({ ...good(offset), ...(offset ? change : {}) }))
    ).rejects.toThrow()
  }
)
