// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { useIntegrationProviderStatusRefresh } from './use-integration-provider-status-refresh'

describe('integration provider status', () => {
  beforeEach(() => {
    useAppStore.setState({
      preflightStatus: null,
      preflightStatusContextKey: null,
      preflightStatusChecked: false
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('re-asks the host on reopen when preflight has not yet been checked', async () => {
    let authenticated = false
    const check = async () => ({
      git: { installed: true },
      gitea: {
        configured: true,
        authenticated,
        account: authenticated ? 'dev' : null,
        baseUrl: 'https://gitea.example.com',
        tokenConfigured: authenticated
      }
    })
    vi.stubGlobal('api', { preflight: { check } })
    const open = async () => {
      const view = renderHook(() => useIntegrationProviderStatusRefresh())
      await act(async () => {})
      return view
    }

    const first = await open()
    expect(useAppStore.getState().preflightStatus?.gitea?.authenticated).toBe(false)
    first.unmount()

    authenticated = true
    useAppStore.setState({ preflightStatusChecked: false })
    await open()

    expect(useAppStore.getState().preflightStatus?.gitea?.authenticated).toBe(true)
  })

  it('does not re-ask on reopen once preflight is already checked for the current context', async () => {
    const check = vi.fn(async () => ({
      git: { installed: true },
      gitea: {
        configured: true,
        authenticated: true,
        account: 'dev',
        baseUrl: 'https://gitea.example.com',
        tokenConfigured: true
      }
    }))
    vi.stubGlobal('api', { preflight: { check } })

    renderHook(() => useIntegrationProviderStatusRefresh()).unmount()
    await act(async () => {})
    renderHook(() => useIntegrationProviderStatusRefresh())
    await act(async () => {})

    expect(check).toHaveBeenCalledTimes(1)
  })
})
