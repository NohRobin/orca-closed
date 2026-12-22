import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { PrepareClaudeAuth } from '../../ipc/pty/host-env/types'
import type { ClaudeStatusLineRateLimits } from '../../../shared/agent-usage/rate-limits/claude-statusline-rate-limits'
import { createProviderAccountServices } from '../../providers/accounts/provider-account-services'
import { resolveHostAgentBaseEnvironment } from '../../runtime/agent-session/environment/structured-agent-shell-environment'
import { isWslHostOrcadProcess } from '../../wsl/filesystem/wsl-guest-windows-drive-path'
import type { BackendServiceCleanup } from '../../backend/service-composition'

type OrcadAccountServices = {
  prepareClaudeAuth: PrepareClaudeAuth
  attachToRuntime: (
    runtime: Pick<
      OrcaRuntimeService,
      'setAccountServices' | 'setCommitMessageAgentEnvironmentResolvers'
    >
  ) => void
}

/** WSL accounts remain desktop-owned. */
export function createOrcadAccountServices(args: {
  store: Store
  setClaudeStatusLineListener: (
    listener: ((event: ClaudeStatusLineRateLimits) => void) | null
  ) => void
  registerCleanup: (cleanup: BackendServiceCleanup) => void
  isWslHost?: () => boolean
}): OrcadAccountServices | null {
  if ((args.isWslHost ?? isWslHostOrcadProcess)()) {
    return null
  }
  const { store } = args
  const services = createProviderAccountServices(store, {
    setClaudeStatusLineListener: args.setClaudeStatusLineListener
  })
  args.registerCleanup(() => {
    services.rateLimits.stop()
    args.setClaudeStatusLineListener(null)
  })
  const prepareClaudeAuth: PrepareClaudeAuth = (target) =>
    services.claudeRuntimeAuth.prepareForClaudeLaunch(target)
  return {
    prepareClaudeAuth,
    attachToRuntime: (runtime) => {
      runtime.setAccountServices({
        claudeAccounts: services.claudeAccounts,
        rateLimits: services.rateLimits
      })
      runtime.setCommitMessageAgentEnvironmentResolvers({
        prepareForClaudeLaunch: prepareClaudeAuth,
        resolveBaseEnvironment: () => resolveHostAgentBaseEnvironment(store.getSettings())
      })
    }
  }
}
