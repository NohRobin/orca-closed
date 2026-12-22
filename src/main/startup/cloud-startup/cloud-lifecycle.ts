import { mainProcessState as state } from '../main-process-state'
import type { SharedBotHosts } from '../../bots/shared-with-me/shared-bot-hosts'
import { stopQuitService } from '../quit/quit-service-stop'

let sharedBotHosts: SharedBotHosts | null = null
let cloudExitCommitted = false

export const isMainProcessCloudFenced = (): boolean => cloudExitCommitted

export function setMainProcessSharedBotHosts(hosts: SharedBotHosts): void {
  sharedBotHosts = hosts
}

/** Re-reads the agents shared with this account, as after a sign-in or a wake. */
export function refreshSharedBotHosts(): void {
  void sharedBotHosts?.refresh()
}

/** Quit and relaunch: the relay host stops taking cloud work before teardown. */
export function fenceMainProcessCloudOnQuit(): void {
  if (cloudExitCommitted) {
    return
  }
  cloudExitCommitted = true
  stopQuitService('shared agents', () => sharedBotHosts?.stop())
  stopQuitService('phone relay', () => state.core.relayHost?.stop())
}
