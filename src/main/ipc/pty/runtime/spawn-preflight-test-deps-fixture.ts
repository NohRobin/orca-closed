import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import { finishPtyShutdown } from '../provider/liveness'
import type { PtyRuntimeControllerDeps } from './controller-deps'

/** Runtime spawn deps for preflight tests: no store, a host default shell, and inert side effects. */
export function makeRuntimePtySpawnTestDeps(
  hostDefaultShell = 'powershell.exe'
): PtyRuntimeControllerDeps {
  return {
    store: undefined,
    getSettings: () => ({
      ...getDefaultSettings('/tmp'),
      terminalWindowsShell: hostDefaultShell
    }),
    adoptStablePane: async () => null,
    getLocalPtyStartupPromise: () => undefined,
    getLocalPtyProviderStartupPromise: () => undefined,
    assertWorkspaceAcceptsNewPty: () => undefined,
    resolvePtySpawnStartupCwd: (_worktreeId, cwd) => cwd,
    requestSerializedBuffer: async () => null,
    shutdownProviderAndDetectExit: async () => false,
    rememberSyntheticKillExit: () => {},
    rememberRetiredRejectedPty: () => {},
    sendPtyExitToRenderer: () => {},
    sendPtySpawnedToRenderer: () => {},
    finishPtyShutdown,
    trustedTerminalHandleEnv: new Set(),
    retiredRejectedPtyIds: new Map(),
    resolvePtyHolderWindow: () => null
  }
}
