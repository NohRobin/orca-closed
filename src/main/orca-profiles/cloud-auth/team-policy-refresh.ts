import type { OrcaAccountService } from '../orca-account-service'

export function scheduleTeamPolicyRefresh(
  _account: Pick<OrcaAccountService, 'refreshAuth'>
): () => void {
  return () => {}
}
