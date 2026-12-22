import type { PtySpawnOperationState } from './spawn-operation-state'
import type { AdoptStablePaneResult } from '../ipc/spawn-types'
import { resolveEarlyPaneSpawnReservationKey } from '../pane/spawn-pane-coordinates'
import { consumeExitedPaneOperation } from '../pane/adopt-stable'
import { ptyOwnership, ptyIncarnationById } from '../provider/ownership-state'
import { attachOnlyViewOf } from '../pane/attach-only-view'
import { pendingRuntimePaneCreatesByOwnerKey } from '../pane/spawn-reservation'
import { getConnectionExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { ensureWslHookRelayForReattach } from '../../../agent-hooks/wsl-relay/wsl-hook-relay-reattach'

export async function beginPtySpawn(
  ctx: PtySpawnOperationState,
  renderer?: boolean
): Promise<AdoptStablePaneResult | null> {
  const args = ctx.args
  // Capture the start once, before startup can yield.
  ctx.launchStartedAt = !args.connectionId ? new Date() : undefined
  // When overlapping a cold deferred daemon start, let provider-independent planning run in parallel
  // and only gate here if an in-flight runtime pane creation must be adopted.
  const startup = ctx.deferredStartupPromise
    ? undefined
    : ctx.deps.getLocalPtyStartupPromise(getConnectionExecutionHostId(args.connectionId))
  if (startup) {
    await startup
  }
  ctx.cwd = ctx.deps.resolvePtySpawnStartupCwd(
    args.worktreeId,
    args.cwd,
    undefined,
    args.connectionId
  )
  // Inherited producers and replacements already own this acquisition and must never await themselves.
  if (
    ctx.paneSpawnOperation ||
    ctx.paneSpawnReservation ||
    ctx.preAdoptedStablePane?.materialized
  ) {
    return null
  }
  const key = resolveEarlyPaneSpawnReservationKey(args)
  const pending = key ? pendingRuntimePaneCreatesByOwnerKey.get(key) : undefined
  if (!pending) {
    return null
  }
  if (ctx.deferredStartupPromise) {
    await ctx.deferredStartupPromise
  }
  const created = await pending.promise
  if (
    pending.operation?.acquisition?.reservation.outcome?.kind === 'registration-exited' &&
    args.tabId &&
    args.leafId
  ) {
    return consumeExitedPaneOperation(
      ctx.deps.runtime,
      ctx.deps.store,
      { ...args, tabId: args.tabId, leafId: args.leafId, renderer },
      pending.operation
    )
  }
  if (
    attachOnlyViewOf(args) &&
    created &&
    created.id === args.sessionId &&
    (created.coldRestore || typeof created.snapshot === 'string') &&
    ptyOwnership.has(created.id) &&
    (created.incarnationId === undefined ||
      ptyIncarnationById.get(created.id) === created.incarnationId)
  ) {
    return {
      result: created,
      owner: { ptyId: created.id, tabId: args.tabId!, leafId: args.leafId! },
      materialized: true
    }
  }
  return null
}

export function reportPtyPaneAdoption(
  ctx: PtySpawnOperationState,
  adopted: AdoptStablePaneResult
): void {
  if (adopted.outcome?.kind === 'registration-exited') {
    return
  }
  ensureWslHookRelayForReattach(adopted.result, ctx.args.connectionId)
}
