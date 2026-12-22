import { OrcaAccountService } from '../orca-profiles/orca-account-service'
import { refreshSharedBotHosts } from './cloud-startup/cloud-lifecycle'
import { mainProcessState as state } from './main-process-state'
import { redeclarePairedDesktopAccounts } from '../ipc/runtime-environments/connections/runtime-environment-request-connections'
import { broadcastOrcaProfileAuthStatusChanged } from '../ipc/profiles/orca-profile-auth-status-broadcast'
import { scheduleTeamPolicyRefresh } from '../orca-profiles/cloud-auth/team-policy-refresh'
import { demandBotSubsystemsIfSignedIn } from '../core-desktop/bot-subsystems-demand'

export function createDesktopOrcaAccountService(
  openBrowser: (url: string) => Promise<void>
): OrcaAccountService {
  const account = new OrcaAccountService({
    openBrowser,
    hooks: {
      onAuthMutation: () => {
        // An auth change retries relay installation after launch-time failure.
        state.core.relayHost?.accountChanged()
        demandBotSubsystemsIfSignedIn()
        refreshSharedBotHosts()
        redeclarePairedDesktopAccounts()
        broadcastOrcaProfileAuthStatusChanged()
      },
      // Only sign-out fences paired phones; reasonless quit/relaunch must not look like logout.
      onBeforeSignOut: () => {
        state.core.relayHost?.signOutStarted()
        // Sharing hides now, not once the logout request returns.
        refreshSharedBotHosts()
      },
      onAfterSignOut: () => {
        refreshSharedBotHosts()
        redeclarePairedDesktopAccounts()
        // A runtime RPC sign-out has no renderer caller to take the new status.
        broadcastOrcaProfileAuthStatusChanged()
      }
    }
  })
  state.core.stopTeamPolicyRefresh?.()
  state.core.stopTeamPolicyRefresh = scheduleTeamPolicyRefresh(account)
  return account
}
