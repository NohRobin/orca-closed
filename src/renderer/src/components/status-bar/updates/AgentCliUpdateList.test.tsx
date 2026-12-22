// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentCliUpdateList } from './AgentCliUpdateList'

const prevApi = window.api

describe('AgentCliUpdateList', () => {
  afterEach(() => {
    cleanup()
    window.api = prevApi
    vi.restoreAllMocks()
  })

  it('renders a flush-left All CLIs up to date empty state with dismiss', () => {
    const onDismiss = vi.fn()
    render(
      <AgentCliUpdateList
        groups={[]}
        onUpdate={vi.fn()}
        onUpdateAll={vi.fn()}
        onDismiss={onDismiss}
      />
    )
    expect(screen.getByText('CLI updates')).toBeTruthy()
    expect(screen.getByText('All CLIs up to date')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
