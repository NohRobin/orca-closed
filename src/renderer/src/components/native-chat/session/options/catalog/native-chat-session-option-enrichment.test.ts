import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionModelCatalogResult } from '../../../../../../../shared/agent-session/agent-session-wire'
import { EXPIRING_AGENT_MODEL_LISTING_TTL_MS } from '../../../../../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../../../../../../../shared/source-control/ai/generation/commit-message-host-key'
import type { RuntimeGitContext } from '@/runtime/source-control/git/runtime-git-client-context'
import {
  startNativeChatCatalogModelDiscovery,
  usesLocalHostModelCatalog
} from './native-chat-session-option-discovery'
import {
  ensureNativeChatModelEnrichment,
  readNativeChatEnrichedModels,
  resetNativeChatModelEnrichmentForTests,
  subscribeNativeChatEnrichedModels
} from './native-chat-session-option-enrichment'

const mockCallStructuredAgentSession = vi.fn()
const mockDiscoverRuntimeCommitMessageModels = vi.fn()

vi.mock('@/runtime/native-chat/requests/structured-agent-session-call', () => ({
  callStructuredAgentSession: (...args: unknown[]) => mockCallStructuredAgentSession(...args)
}))

vi.mock('@/runtime/source-control/git/runtime-git-model-discovery', () => ({
  discoverRuntimeCommitMessageModels: (...args: unknown[]) =>
    mockDiscoverRuntimeCommitMessageModels(...args)
}))

function localContext(prefs?: RuntimeGitContext['prefs']): RuntimeGitContext {
  return {
    target: { kind: 'local' },
    prefs,
    worktreeId: 'wt-1',
    worktreePath: '/repo'
  }
}

function modelRow(id: string, label: string, isDefault = false) {
  return { id, label, isDefault, efforts: [] }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
  }
}

describe('TUI native chat model catalog enrichment', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    mockCallStructuredAgentSession.mockReset()
    mockDiscoverRuntimeCommitMessageModels.mockReset()
    resetNativeChatModelEnrichmentForTests()
  })

  afterEach(() => {
    resetNativeChatModelEnrichmentForTests()
    vi.useRealTimers()
  })

  it('keeps an in-flight CLI discovery probe pending across unmount and delivers models to remounted listeners', async () => {
    const wslCtx = localContext()
    let resolveCli!: (value: unknown) => void
    mockDiscoverRuntimeCommitMessageModels.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCli = resolve
        })
    )

    const firstUpdates: string[][] = []
    const unsubscribeFirst = subscribeNativeChatEnrichedModels('claude', 'wsl:Ubuntu', (models) =>
      firstUpdates.push(models.map((m) => m.id))
    )
    ensureNativeChatModelEnrichment({
      agent: 'claude',
      hostKey: 'wsl:Ubuntu',
      usesHostCatalog: usesLocalHostModelCatalog('claude', wslCtx, 'wsl:Ubuntu'),
      discover: (callbacks) =>
        startNativeChatCatalogModelDiscovery('claude', wslCtx, 'wsl:Ubuntu', callbacks)
    })
    expect(mockDiscoverRuntimeCommitMessageModels).toHaveBeenCalledTimes(1)

    // Unmount last listener while one-shot CLI probe is still in flight.
    unsubscribeFirst()

    // Remount while still pending: must coalesce onto the existing probe instead of spawning a second CLI process.
    const remountedUpdates: string[][] = []
    const unsubscribeRemounted = subscribeNativeChatEnrichedModels(
      'claude',
      'wsl:Ubuntu',
      (models) => remountedUpdates.push(models.map((m) => m.id))
    )
    ensureNativeChatModelEnrichment({
      agent: 'claude',
      hostKey: 'wsl:Ubuntu',
      usesHostCatalog: usesLocalHostModelCatalog('claude', wslCtx, 'wsl:Ubuntu'),
      discover: (callbacks) =>
        startNativeChatCatalogModelDiscovery('claude', wslCtx, 'wsl:Ubuntu', callbacks)
    })
    expect(mockDiscoverRuntimeCommitMessageModels).toHaveBeenCalledTimes(1)

    resolveCli({
      success: true,
      catalogOrigin: 'probe',
      models: [{ id: 'claude-opus-4-6', label: 'Opus 4.6' }]
    })
    await flushMicrotasks()

    expect(firstUpdates).toHaveLength(0)
    expect(remountedUpdates).toEqual([['claude-opus-4-6']])
    expect(readNativeChatEnrichedModels('claude', 'wsl:Ubuntu')?.map((m) => m.id)).toEqual([
      'claude-opus-4-6'
    ])
    unsubscribeRemounted()
  })

  it('keeps non-expiring agents (Claude) settled once loaded, while still waiting on cold listingInProgress', async () => {
    const context = localContext()
    mockCallStructuredAgentSession
      .mockResolvedValueOnce({
        origin: 'unknown',
        listingInProgress: true
      } satisfies AgentSessionModelCatalogResult)
      .mockResolvedValueOnce({
        origin: 'probe',
        fetchedAt: Date.now(),
        models: [modelRow('claude-sonnet-4-6', 'Sonnet 4.6', true)]
      } satisfies AgentSessionModelCatalogResult)

    ensureNativeChatModelEnrichment({
      agent: 'claude',
      hostKey: LOCAL_COMMIT_MESSAGE_HOST_KEY,
      usesHostCatalog: usesLocalHostModelCatalog('claude', context, LOCAL_COMMIT_MESSAGE_HOST_KEY),
      discover: (callbacks) =>
        startNativeChatCatalogModelDiscovery(
          'claude',
          context,
          LOCAL_COMMIT_MESSAGE_HOST_KEY,
          callbacks
        )
    })
    await flushMicrotasks()

    expect(mockCallStructuredAgentSession).toHaveBeenCalledTimes(2)
    expect(
      readNativeChatEnrichedModels('claude', LOCAL_COMMIT_MESSAGE_HOST_KEY)?.map((m) => m.id)
    ).toEqual(['claude-sonnet-4-6'])

    // Even after 15m+ and with refreshOnDemand, non-expiring Claude never re-reads.
    vi.advanceTimersByTime(EXPIRING_AGENT_MODEL_LISTING_TTL_MS * 2)
    ensureNativeChatModelEnrichment({
      agent: 'claude',
      hostKey: LOCAL_COMMIT_MESSAGE_HOST_KEY,
      usesHostCatalog: true,
      refreshOnDemand: true,
      discover: (callbacks) =>
        startNativeChatCatalogModelDiscovery(
          'claude',
          context,
          LOCAL_COMMIT_MESSAGE_HOST_KEY,
          callbacks
        )
    })
    await flushMicrotasks()
    expect(mockCallStructuredAgentSession).toHaveBeenCalledTimes(2)
  })
})
