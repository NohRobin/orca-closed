// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { useZonesHeldWhileEngaged } from './use-order-hold'

afterEach(() => {
  document.body.innerHTML = ''
})

const zones = (entries: Record<string, string>): Map<string, string> =>
  new Map(Object.entries(entries))

function setup() {
  document.body.innerHTML =
    '<div data-bot-sidebar-list><button id="row"></button></div><button id="chat"></button>'
  const row = document.querySelector<HTMLElement>('#row')!
  const chat = document.querySelector<HTMLElement>('#chat')!
  const { result, rerender } = renderHook(({ live }) => useZonesHeldWhileEngaged(live, 'bots'), {
    initialProps: { live: zones({ a: 'working', b: 'rest' }) }
  })
  return { row, chat, shown: () => Object.fromEntries(result.current), rerender }
}

it('keeps a bot in its area while the pointer is on the list, then moves it', () => {
  const { row, chat, shown, rerender } = setup()
  act(() => void row.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
  // A bot listed meanwhile takes its own area at once.
  rerender({ live: zones({ a: 'attention', b: 'rest', c: 'attention' }) })
  expect(shown()).toEqual({ a: 'working', b: 'rest', c: 'attention' })
  act(() => void chat.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
  expect(shown()).toEqual({ a: 'attention', b: 'rest', c: 'attention' })
})

it('holds for keyboard focus too, until focus leaves the list', () => {
  const { row, chat, shown, rerender } = setup()
  const matches = row.matches.bind(row)
  Object.assign(row, {
    // happy-dom never matches :focus-visible.
    matches: (selector: string) => selector === ':focus-visible' || matches(selector)
  })
  act(() => row.focus())
  rerender({ live: zones({ a: 'attention', b: 'rest' }) })
  expect(shown()).toEqual({ a: 'working', b: 'rest' })
  act(() => chat.focus())
  expect(shown()).toEqual({ a: 'attention', b: 'rest' })
})
