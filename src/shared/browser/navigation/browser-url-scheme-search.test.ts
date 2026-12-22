import { expect, it } from 'vitest'
import { normalizeBrowserNavigationUrl, resolveBrowserNavigationTarget } from './browser-url'

it('never sends unknown-scheme prose to external search engines while preserving valid local/web URLs', () => {
  const pastedError = 'TypeError: Cannot read properties of undefined'

  expect(resolveBrowserNavigationTarget(pastedError, 'google')).toBe(null)
  expect(normalizeBrowserNavigationUrl('error: listen EADDRINUSE', 'google')).toBe(null)
  expect(normalizeBrowserNavigationUrl('site:github.com orca', 'google')).toBe(null)
  expect(normalizeBrowserNavigationUrl(pastedError)).toBe(null)
  expect(normalizeBrowserNavigationUrl('javascript: alert(1)')).toBe(null)

  expect(resolveBrowserNavigationTarget('https://example.com/foo bar', 'google')).toEqual({
    url: 'https://example.com/foo%20bar',
    isSearch: false
  })
  expect(resolveBrowserNavigationTarget('localhost:3000/foo bar', 'google')).toEqual({
    url: 'http://localhost:3000/foo%20bar',
    isSearch: false
  })
})
