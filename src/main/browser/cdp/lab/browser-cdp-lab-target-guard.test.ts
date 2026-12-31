import { expect, it } from 'vitest'
import { BrowserCdpLabTargetGuard } from './browser-cdp-lab-target-guard'

const tree = (name: string, id = 7) => ({
  nodes: [{ backendDOMNodeId: id, role: { value: 'button' }, name: { value: name } }]
})
const press = { type: 'mousePressed' }

function readScreen(): BrowserCdpLabTargetGuard {
  const guard = new BrowserCdpLabTargetGuard()
  guard.begin('snapshot')
  guard.sawTree(tree('Save'))
  return guard
}
async function click(
  guard: BrowserCdpLabTargetGuard,
  now: () => Promise<unknown>,
  between = () => {}
): Promise<string | null | undefined> {
  guard.begin('click')
  const found = await guard.check('DOM.resolveNode', { backendNodeId: 7 }, now)
  between()
  return found ?? (await guard.check('Input.dispatchMouseEvent', press, now))
}

it('clicks the element that was read, and only then may have acted', async () => {
  const guard = readScreen()
  guard.begin('click')
  await guard.check('DOM.resolveNode', { backendNodeId: 7 }, async () => tree('Save'))
  expect(guard.sent).toBe(false)
  expect(await click(guard, async () => tree('Save'))).toBeNull()
  expect(guard.sent).toBe(true)
})

it('refuses the same element once it says something else, even at the last moment', async () => {
  const guard = readScreen()
  expect(await click(guard, async () => tree('Approve'))).toEqual(expect.any(String))
  let name = 'Save'
  const late = click(
    guard,
    async () => tree(name),
    () => (name = 'Approve')
  )
  expect(await late).toEqual(expect.any(String))
  expect(guard.sent).toBe(false)
})

it('refuses an element that is gone, and the search for another like it', async () => {
  const guard = readScreen()
  const gone = async (): Promise<unknown> => {
    throw new Error('No node with given id found')
  }
  expect(await click(guard, gone)).toEqual(expect.any(String))
  guard.begin('click')
  expect(await guard.check('Accessibility.getFullAXTree', {}, gone)).toEqual(expect.any(String))
  // Whatever the helper tries next in this action stays refused.
  expect(await guard.check('Input.dispatchMouseEvent', press, gone)).toEqual(expect.any(String))
  expect(guard.sent).toBe(false)
})

it('sends nothing once the page starts to leave', async () => {
  const guard = readScreen()
  const outcome = click(
    guard,
    async () => tree('Save'),
    () => guard.pageLeaving()
  )
  expect(await outcome).toEqual(expect.any(String))
  expect(guard.sent).toBe(false)
})

it.each([
  [true, null],
  [false, expect.any(String)]
])('sends a key after a fill only while its field has the focus: %s', async (focused, answer) => {
  const guard = readScreen()
  guard.begin('fill')
  await guard.check('DOM.resolveNode', { backendNodeId: 7 }, async () => tree('Save'))
  guard.begin('press', true)
  const asked: unknown[] = []
  const outcome = await guard.check(
    'Input.dispatchKeyEvent',
    { type: 'keyDown' },
    async (method, params) => {
      asked.push(params.backendNodeId ?? params.objectId)
      return method === 'DOM.resolveNode'
        ? { object: { objectId: 'field' } }
        : { result: { value: focused } }
    }
  )
  expect(outcome).toEqual(answer)
  expect(asked).toEqual([7, 'field'])
  expect(guard.sent).toBe(focused)
})

it('fails closed on unread nodes, clicks without target resolution, and target switching in one action', async () => {
  const guard = readScreen()
  guard.begin('click')
  expect(
    await guard.check('DOM.resolveNode', { backendNodeId: 999 }, async () => tree('Delete', 999))
  ).toEqual(expect.any(String))
  expect(guard.sent).toBe(false)

  guard.begin('click')
  expect(await guard.check('Input.dispatchMouseEvent', press, async () => tree('Save'))).toEqual(
    expect.any(String)
  )
  expect(guard.sent).toBe(false)

  guard.begin('click')
  expect(
    await guard.check('DOM.resolveNode', { backendNodeId: 7 }, async () => tree('Save'))
  ).toBeNull()
  expect(
    await guard.check('DOM.resolveNode', { backendNodeId: 999 }, async () => tree('Delete', 999))
  ).toEqual(expect.any(String))
  expect(guard.sent).toBe(false)
})

it.each(['DOM.getBoxModel', 'DOM.getContentQuads', 'DOM.scrollIntoViewIfNeeded'])(
  'tracks and validates backendNodeId passed to %s',
  async (method) => {
    const guard = readScreen()
    guard.begin('click')
    expect(
      await guard.check(method, { backendNodeId: 999 }, async () => tree('Delete', 999))
    ).toEqual(expect.any(String))

    guard.begin('click')
    expect(await guard.check(method, { backendNodeId: 7 }, async () => tree('Save'))).toBeNull()
    expect(guard.check(method, { objectId: 'obj-7' }, async () => tree('Save'))).toBeNull()
    expect(
      await guard.check('Input.dispatchMouseEvent', press, async () => tree('Save'))
    ).toBeNull()
    expect(guard.sent).toBe(true)
  }
)

it('allows fill key events under steps and lets press char proceed after rawKeyDown moves focus', async () => {
  const guard = readScreen()
  const calls: string[] = []
  guard.begin('fill', true)
  expect(
    await guard.check('DOM.resolveNode', { backendNodeId: 7 }, async (method) => {
      calls.push(method)
      return tree('Save')
    })
  ).toBeNull()
  expect(
    await guard.check(
      'Input.dispatchKeyEvent',
      { type: 'keyDown', key: 'Backspace' },
      async (m) => {
        calls.push(m)
        return {}
      }
    )
  ).toBeNull()
  expect(calls).toEqual(['Accessibility.getPartialAXTree'])
  expect(guard.sent).toBe(true)

  guard.begin('press', true)
  let focused = true
  let focusChecks = 0
  const send = async (method: string) => {
    if (method === 'DOM.resolveNode') {
      focusChecks += 1
      return { object: { objectId: 'field' } }
    }
    return { result: { value: focused } }
  }
  expect(
    await guard.check('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter' }, send)
  ).toBeNull()
  expect(guard.sent).toBe(true)
  // A page keydown handler may blur or move focus before the matching char event arrives.
  focused = false
  expect(await guard.check('Input.dispatchKeyEvent', { type: 'char', text: '\r' }, send)).toBeNull()
  expect(guard.check('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter' }, send)).toBeNull()
  expect(focusChecks).toBe(1)
})
