import { AsyncLocalStorage } from 'node:async_hooks'
import { isRecord } from '../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'

const optOut = new AsyncLocalStorage<boolean>()

export function runWithRequestedActionEffects<T>(params: unknown, run: () => T): T {
  return isRecord(params) && params.noEffects === true ? optOut.run(true, run) : run()
}

export function skipsActionEffects(): boolean {
  return optOut.getStore() === true
}
