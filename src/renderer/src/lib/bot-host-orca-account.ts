import type { OrcaAccountServerStatus } from '../../../shared/orca-account-server-sign-in'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'

export function useBotHostOrcaAccount(
  _hostId: ExecutionHostId,
  _read = true
): OrcaAccountServerStatus | null {
  return null
}
