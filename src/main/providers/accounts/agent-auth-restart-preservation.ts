import type { Store } from '../../persistence/loading-store/store'

const AUTH_PRESERVATION_TIMEOUT_MS = 2_000

type ShutdownStore = Pick<Store, 'flushPendingOrThrowAsync'>

export type AgentAuthRestartPreservationOptions = {
  store?: ShutdownStore | null
}

export async function preserveAgentAuthBeforeRestart({
  store
}: AgentAuthRestartPreservationOptions): Promise<void> {
  if (!store) {
    return
  }
  await runWithinLifecycleTimeout(
    'Store persistence',
    () => store.flushPendingOrThrowAsync({ drainToStableGeneration: false }),
    AUTH_PRESERVATION_TIMEOUT_MS
  )
}

async function runWithinLifecycleTimeout(
  step: string,
  run: () => Promise<void>,
  timeoutMs: number
): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | null = null
  const operation = Promise.resolve()
    .then(run)
    .catch((error) => {
      logStepFailure(step, error)
    })

  // Timeout releases the restart path without canceling an in-flight sync.
  const timeoutResult = new Promise<'timeout'>((resolve) => {
    timeout = setTimeout(() => resolve('timeout'), timeoutMs)
  })

  const result = await Promise.race([operation.then(() => 'done' as const), timeoutResult])
  if (result === 'timeout') {
    logStepTimeout(step, timeoutMs)
    return
  }

  if (timeout) {
    clearTimeout(timeout)
  }
}

function logStepFailure(step: string, error: unknown): void {
  console.warn(
    `[agent-auth-restart] ${step} failed (${describeErrorKind(error)}); continuing restart/update`
  )
}

function logStepTimeout(step: string, timeoutMs: number): void {
  console.warn(`[agent-auth-restart] ${step} exceeded ${timeoutMs}ms; continuing restart/update`)
}

function describeErrorKind(error: unknown): string {
  if (error instanceof Error) {
    return error.name || 'Error'
  }
  return typeof error
}
