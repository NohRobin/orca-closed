import { teamSharingOn } from '../../bots/team-share/team-sharing-switch'
import { SharedBotHostStore } from '../../bots/shared-with-me/shared-bot-host-store'
import { keptSharedHostRegistry } from '../../bots/shared-with-me/shared-bot-host-key'
import { setSharedHosts } from '../../../shared/remote-runtime/pairing/shared-host-keys'
import { registerSharedBotHostsHandlers } from '../../ipc/shared-bot-hosts'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { onSystemResume } from '../../power/system-power-lifecycle'
import { mainProcessState as state } from '../main-process-state'
import {
  isMainProcessCloudFenced,
  refreshSharedBotHosts,
  setMainProcessSharedBotHosts
} from './cloud-lifecycle'

export function installMainProcessConnectorCloud(serve: boolean): void {
  if (isMainProcessCloudFenced() || !state.core.runtime || !state.store) {
    return
  }
  const runtime = state.core.runtime
  const userDataPath = getProfileUserDataPath()
  if (serve) {
    const kept = new SharedBotHostStore(userDataPath)
    const loaded = kept.load()
    setSharedHosts(
      keptSharedHostRegistry(
        kept,
        () => kept.list(),
        () => loaded,
        teamSharingOn
      )
    )
    return
  }
  const store = state.store
  const sharedBotHosts = registerSharedBotHostsHandlers({
    userDataPath,
    isFenced: isMainProcessCloudFenced,
    homes: {
      folderWorkspaceIds: () => store.getFolderWorkspaces().map((home) => home.id),
      deleteFolderWorkspace: (id) =>
        runtime.deleteFolderWorkspace(id, { discardUnsavedDrafts: true })
    },
    phoneSharesChanged: () => runtime.notifySharedBotsChanged()
  })
  setMainProcessSharedBotHosts(sharedBotHosts)
  onSystemResume(() => {
    refreshSharedBotHosts()
  })
}

export function connectMainProcessConnectorCloud(): void {}
