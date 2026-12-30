import type { RegisterSshRequest } from '../../ssh/application/ssh-application-requests'
import {
  setSshTargetRegistryHandlers,
  getSshTargetRegistryStore
} from '../../ssh/targets/ssh-target-registry'
import {
  assertSshConnectsNotFenced,
  connectInFlight,
  runSshTestConnectionProbe
} from './ssh-connect-attempt-registry'
import { connectTarget } from './ssh-connect-flow'
import { connectionManager } from './ssh-ipc-context'
import { getPublicSshState } from './ssh-renderer-broadcast'
import { disconnectSshHostForUser } from './ssh-host-user-disconnect'
import { getManagedOrcadFenceEnvironmentId } from '../../../shared/remote-runtime/ssh/managed-orcad-ssh-owner'
import { findsOrcadTemplate } from '../../orcad/artifact-slots/orcad-artifact-materializer'
import { errorMessage } from '../../../shared/errors/error-message'
import {
  clearSshCredentialDeclined,
  isSshCredentialDeclined
} from '../../ssh/authentication/ssh-credential-decline'

export function registerSshConnectionHandlers(handle: RegisterSshRequest): void {
  setSshTargetRegistryHandlers({
    connect: connectTarget,
    getState: (targetId: string) => getPublicSshState(targetId)
  })

  handle('ssh:connect', async (args: { targetId: string; automatic?: boolean }) => {
    return connectTarget(args.targetId, { automatic: args.automatic === true })
  })

  handle('ssh:disconnect', async (args: { targetId: string }) => {
    await disconnectSshHostForUser(args.targetId)
  })

  handle('ssh:getState', (args: { targetId: string }) => {
    return getPublicSshState(args.targetId)
  })

  // Auto-connect callers need to avoid prompts when credentials were declined or are no longer cached.
  handle('ssh:needsPassphrasePrompt', (args: { targetId: string }) => {
    if (isSshCredentialDeclined(args.targetId)) {
      return true
    }
    const target = getSshTargetRegistryStore()!.getTarget(args.targetId)
    if (!target?.lastRequiredPassphrase) {
      return false
    }
    return !connectionManager!.hasCachedCredential(target)
  })

  handle('ssh:testConnection', async (args: { targetId: string }) => {
    const target = getSshTargetRegistryStore()!.getTarget(args.targetId)
    if (!target) {
      throw new Error(`SSH target "${args.targetId}" not found`)
    }
    clearSshCredentialDeclined(args.targetId)

    // Probe disconnect would tear down an active connect; join its attempt instead.
    const inFlight = connectInFlight.get(args.targetId)
    if (inFlight) {
      try {
        const state = await inFlight.promise
        return { success: true, state }
      } catch (err) {
        return { success: false, error: errorMessage(err) }
      }
    }

    // Track probe completion so shutdown can join its otherwise sessionless transport.
    const probe = runSshTestConnectionProbe(args.targetId, async () => {
      // Do not open probe transports after the shutdown drain.
      assertSshConnectsNotFenced()
      // Probing a user-disconnected host must leave it disconnected.
      const conn = await connectionManager!.connect(target, { probe: true })
      const state = conn.getState()
      await connectionManager!.disconnect(args.targetId)
      return state
    })
    try {
      const state = await probe
      // Connect would fail right after a passing test, so say why now; a host with a server still connects.
      const serverFilesMissing =
        !getManagedOrcadFenceEnvironmentId(target) && !(await findsOrcadTemplate())
      return { success: true, state, ...(serverFilesMissing ? { serverFilesMissing } : {}) }
    } catch (err) {
      return { success: false, error: errorMessage(err) }
    }
  })
}
