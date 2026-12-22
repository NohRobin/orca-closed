import type { RateLimitService } from '../rate-limits/service/rate-limit-service'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'

const RATE_LIMIT_IPC_CHANNELS = [
  'rateLimits:get',
  'rateLimits:getReadings',
  'rateLimits:refresh',
  'rateLimits:refreshOnOwnerReturn',
  'rateLimits:useClaudeResetGrant',
  'rateLimits:refreshClaudeForTarget',
  'rateLimits:fetchInactiveClaudeAccounts',
  'rateLimits:refreshOpenCodeGo',
  'rateLimits:readUsageForRuntimeTarget'
] as const

export function registerLazyRateLimitHandlers(
  rateLimits: RateLimitService,
  getSettings: () => GlobalSettings
): void {
  registerLazyIpcHandleGroup(RATE_LIMIT_IPC_CHANNELS, async (ipc) => {
    const { registerRateLimitHandlers } = await import('./rate-limits')
    registerRateLimitHandlers(rateLimits, getSettings, ipc)
  })
}
