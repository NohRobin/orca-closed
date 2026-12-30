// @vitest-environment happy-dom
// "Installed only after you've read it": what a review may approve once the host's answers change.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitSourceItem, GitSourceView } from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { TeamRepositoriesBand } from './TeamRepositoriesBand'
import { useTeamSkillChanges, type TeamSkillChanges } from './use-team-skill-changes'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: rpc }))

const HERE: RuntimeClientTarget = { kind: 'local' }
const THERE: RuntimeClientTarget = { kind: 'environment', environmentId: 'other' }

const item = (name: string, version: string, kind: GitSourceItem['kind'] = 'skill') => ({
  kind,
  name,
  change: 'add' as const,
  detail: `${name} detail`,
  token: `${name}-${version}`
})
const sourceWith = (items: GitSourceItem[], url = 'http://git.internal/team/a'): GitSourceView => ({
  id: 'a',
  name: 'team/a',
  url,
  ref: '',
  parts: { skills: true, mcp: true, wiki: false },
  repository: { refreshedAt: '2026-01-02T03:04:05.000Z' },
  wiki: { pageCount: 0 },
  items
})

let listed: GitSourceView
let unreadable: Set<string>
let applied: unknown[]
let team: TeamSkillChanges

function Page({ target }: { target: RuntimeClientTarget }): React.JSX.Element {
  team = useTeamSkillChanges(target)
  return <TeamRepositoriesBand team={team} />
}

beforeEach(() => {
  listed = sourceWith([item('notes', '1'), item('phone', '1', 'mcp')])
  unreadable = new Set()
  applied = []
  rpc.mockImplementation(async (_target, method: string, params: { name: string }) => {
    if (method === 'gitSources.review') {
      if (unreadable.has(params.name)) {
        throw new Error('unreadable')
      }
      return { token: listed.items.find(({ name }) => name === params.name)?.token, files: [] }
    }
    if (method === 'gitSources.apply') {
      applied.push(params)
      return { source: sourceWith([]) }
    }
    return { sources: [listed] }
  })
})
afterEach(cleanup)

const include = (name: string): HTMLElement =>
  screen.getByRole('checkbox', { name: `Include ${name}` })
const applyButton = (): HTMLButtonElement => screen.getByRole('button', { name: /^Apply \d/ })
const isIncluded = (name: string): boolean => include(name).getAttribute('aria-checked') === 'true'

async function openReview() {
  const page = render(<Page target={HERE} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Review changes from team/a' }))
  await waitFor(() => expect(applyButton().disabled).toBe(false))
  return page
}
async function hostNowLists(next: GitSourceView): Promise<void> {
  listed = next
  await act(() => team.load())
}

it('leaves what changed or appeared during a review out until the user includes it', async () => {
  await openReview()
  fireEvent.click(include('phone'))
  expect(applyButton().textContent).toBe('Apply 1 selected')

  await hostNowLists(sourceWith([item('notes', '1'), item('phone', '2', 'mcp')]))
  expect([isIncluded('notes'), isIncluded('phone')]).toEqual([true, false])
  expect(screen.getAllByText('Changed since you opened this')).toHaveLength(1)

  // The same number of items, one replaced by another.
  await hostNowLists(sourceWith([item('notes', '2'), item('guide', '1')]))
  expect([isIncluded('notes'), isIncluded('guide')]).toEqual([false, false])
  expect(applyButton().disabled).toBe(true)

  fireEvent.click(include('guide'))
  await waitFor(() => expect(applyButton().disabled).toBe(false))
  fireEvent.click(applyButton())
  await waitFor(() =>
    expect(applied).toEqual([
      { id: 'a', items: [{ kind: 'skill', name: 'guide', token: 'guide-1' }] }
    ])
  )
})

it('applies nothing the user could not read', async () => {
  unreadable.add('phone')
  await openReview()
  await screen.findByRole('alert')
  expect(isIncluded('phone')).toBe(false)
  expect(applyButton().textContent).toBe('Apply 1 selected')
  fireEvent.click(include('phone'))
  expect(applyButton().textContent).toBe('Apply 1 selected')
  fireEvent.click(applyButton())
  await waitFor(() =>
    expect(applied).toEqual([
      { id: 'a', items: [{ kind: 'skill', name: 'notes', token: 'notes-1' }] }
    ])
  )
})

it('ends the review when the repository moves or another host is shown', async () => {
  const page = await openReview()
  // The new address offers the very same names and content.
  await hostNowLists({ ...listed, url: 'http://git.internal/team/b' })
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(() => team.load())
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Review changes from team/a' }))
  await screen.findByRole('dialog')
  page.rerender(<Page target={THERE} />)
  await screen.findByRole('button', { name: 'Review changes from team/a', hidden: true })
  expect(screen.queryByRole('dialog')).toBeNull()
  page.rerender(<Page target={HERE} />)
  await act(() => team.load())
  expect(screen.queryByRole('dialog')).toBeNull()
})
