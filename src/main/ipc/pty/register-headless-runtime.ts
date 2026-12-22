import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { Store } from '../../persistence/loading-store/store'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { PrepareClaudeAuth } from './host-env/types'
import { installPtyIpc } from './register-handlers'
import { hydrateLocalPtyRegistryAtBoot } from '../../memory/hydrate-local-pty-registry'

export function registerHeadlessPtyRuntime(
  runtime: OrcaRuntimeService,
  getSettings?: () => GlobalSettings,
  prepareClaudeAuth?: PrepareClaudeAuth,
  store?: Store,
  lifecycle?: {
    onInstalled?: (session: ReturnType<typeof installPtyIpc>) => void
  }
): Promise<void> {
  const session = installPtyIpc({
    runtime,
    getSettings,
    prepareClaudeAuth,
    store
  })
  lifecycle?.onInstalled?.(session)
  return store ? hydrateLocalPtyRegistryAtBoot(store) : Promise.resolve()
}
