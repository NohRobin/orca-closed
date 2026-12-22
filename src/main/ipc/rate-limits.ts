import { ipcMain } from 'electron'
import type { RateLimitService } from '../rate-limits/service/rate-limit-service'
import type {
  RateLimitRuntimeTarget,
  RuntimeTargetUsageProvider,
  TargetUsageReadProvider,
  UseClaudeResetGrantRequest
} from '../../shared/agent-usage/rate-limits/rate-limit-types'
import { UseClaudeResetGrantParams } from '../../shared/rpc-contract/accounts/accounts-params'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { getSelectedClaudeAccountIdForTarget } from '../claude-accounts/selection/runtime-selection'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'

export function registerRateLimitHandlers(
  rateLimits: RateLimitService,
  getSettings: () => GlobalSettings,
  ipc: IpcHandleRegistrar = ipcMain
): void {
  ipc.handle('rateLimits:get', () => rateLimits.getState())
  ipc.handle('rateLimits:getReadings', (_event, hostId?: string) =>
    rateLimits.getUsageReadings(typeof hostId === 'string' ? hostId : undefined)
  )
  ipc.handle('rateLimits:refresh', (_event, displayedAccounts?: RuntimeTargetUsageProvider[]) =>
    rateLimits.refresh(Array.isArray(displayedAccounts) ? displayedAccounts : [])
  )
  ipc.handle('rateLimits:refreshOnOwnerReturn', () => rateLimits.refreshOnOwnerReturn())
  ipc.handle('rateLimits:useClaudeResetGrant', (_event, rawRequest: UseClaudeResetGrantRequest) =>
    rateLimits.useClaudeResetGrant(UseClaudeResetGrantParams.parse(rawRequest))
  )
  ipc.handle('rateLimits:refreshClaudeForTarget', (_event, target: RateLimitRuntimeTarget) =>
    rateLimits.refreshClaudeForTarget(target, true)
  )
  ipc.handle(
    'rateLimits:fetchInactiveClaudeAccounts',
    (_event, nativeChatPreview?: boolean, force?: boolean) =>
      rateLimits.fetchInactiveClaudeAccountsOnOpen(nativeChatPreview === true, force === true)
  )
  ipc.handle('rateLimits:refreshOpenCodeGo', () => rateLimits.refreshOpenCodeGo())
  // Why: a focused WSL host's distro usage is read without switching the desktop's own target.
  ipc.handle(
    'rateLimits:readUsageForRuntimeTarget',
    (
      _event,
      target: RateLimitRuntimeTarget,
      providers: TargetUsageReadProvider[],
      explicit?: boolean
    ) =>
      rateLimits.readUsageForRuntimeTarget(
        target,
        providers,
        () => {
          const settings = getSettings()
          return {
            claude: getSelectedClaudeAccountIdForTarget(settings, target)
          }
        },
        explicit === true
      )
  )
}
