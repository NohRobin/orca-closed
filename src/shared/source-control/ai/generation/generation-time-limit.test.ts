import { expect, it } from 'vitest'
import { generationTimeLimitParam, generationTimeLimitSeconds } from './generation-time-limit'

it.each([
  [undefined, 60],
  [null, 60],
  ['180', 60],
  [Number.NaN, 60],
  [5, 60],
  [180, 180],
  [99_999, 600]
])('reads a saved limit of %s as %s seconds', (saved, seconds) => {
  expect(generationTimeLimitSeconds(saved)).toBe(seconds)
})

it('leaves the request of settings saved by an earlier version unchanged', () => {
  expect(generationTimeLimitParam({})).toEqual({})
  expect(generationTimeLimitParam({ generationTimeLimitSeconds: 300 })).toEqual({
    timeLimitSeconds: 300
  })
})
