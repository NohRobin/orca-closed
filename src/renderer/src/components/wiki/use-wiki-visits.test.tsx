// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useWikiVisits, type WikiCitedPlace } from './use-wiki-visits'

afterEach(cleanup)

const home = { id: '0123456789abcdef', path: 'Home.md' }
const page = (path: string, request?: number, offset?: number): WikiCitedPlace => ({
  id: home.id,
  path,
  request,
  offset
})

function openPanel(workspaceId: string, citation?: WikiCitedPlace) {
  return renderHook(
    (link: WikiCitedPlace | undefined) => useWikiVisits(null, home, true, link, workspaceId),
    { initialProps: citation }
  )
}

it('opens each clicked link once, and keeps the page and the way back while the panel is closed', () => {
  const first = openPanel('bot-1', page('deploy.md', 1, 2203))
  expect(first.result.current.place?.path).toBe('deploy.md')
  expect(first.result.current.visit.jump).toEqual({ offset: 2203 })

  first.rerender(page('leave.md', 2))
  expect(first.result.current.place?.path).toBe('leave.md')
  act(() => first.result.current.open(page('setup.md')))
  first.result.current.scroll.top = 340
  first.unmount()

  // The same click is still in the store; reopening must not go back to it.
  const again = openPanel('bot-1', page('leave.md', 2))
  expect(again.result.current.place?.path).toBe('setup.md')
  expect(again.result.current.scroll.top).toBe(340)
  act(() => again.result.current.goBack())
  expect(again.result.current.place?.path).toBe('leave.md')
  act(() => again.result.current.goBack())
  expect(again.result.current.place?.path).toBe('deploy.md')

  // A second click on the same link is a new request.
  again.rerender(page('leave.md', 3))
  expect(again.result.current.place?.path).toBe('leave.md')

  expect(openPanel('bot-2').result.current.place?.path).toBe('Home.md')
})
