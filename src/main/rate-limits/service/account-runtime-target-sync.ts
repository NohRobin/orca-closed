import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import type { RateLimitService } from './rate-limit-service'
import { getInitialClaudeRateLimitTarget } from '../providers/claude/claude-rate-limit-target'
import {
  localAccountRuntimeTargetKey,
  resolveLocalAccountUsageTarget
} from '../../../shared/agent-accounts/local-account-runtime'

type AccountRuntimeRateLimitService = Pick<
  RateLimitService,
  'getState' | 'refreshClaudeForTarget' | 'refresh'
>

type RuntimeTarget = {
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

export function createAccountRuntimeTargetSettingsSync(
  rateLimits: AccountRuntimeRateLimitService,
  initialSettings: GlobalSettings,
  platform: NodeJS.Platform = process.platform
): (updates: Partial<GlobalSettings>, settings: GlobalSettings) => Promise<void> {
  let settingsTargets = getSettingsTargets(initialSettings, platform)

  return async (updates, settings): Promise<void> => {
    if (!containsAccountRuntimeTargetUpdate(updates)) {
      return
    }

    const nextSettingsTargets = getSettingsTargets(settings, platform)
    const claudePolicyChanged = !isSameTarget(settingsTargets.claude, nextSettingsTargets.claude)
    const usageTargetChanged =
      localAccountRuntimeTargetKey(settingsTargets.usage) !==
      localAccountRuntimeTargetKey(nextSettingsTargets.usage)
    settingsTargets = nextSettingsTargets
    if (!claudePolicyChanged && !usageTargetChanged) {
      return
    }

    const current = await rateLimits.getState()
    if (claudePolicyChanged && !isSameTarget(current.claudeTarget, nextSettingsTargets.claude)) {
      await rateLimits.refreshClaudeForTarget(nextSettingsTargets.claude)
    }
    if (usageTargetChanged) {
      await rateLimits.refresh()
    }
  }
}

function getSettingsTargets(settings: GlobalSettings, platform: NodeJS.Platform) {
  return {
    claude: getInitialClaudeRateLimitTarget(settings, platform),
    usage: resolveLocalAccountUsageTarget(settings, platform)
  }
}

function containsAccountRuntimeTargetUpdate(updates: Partial<GlobalSettings>): boolean {
  return (
    'localAccountRuntime' in updates ||
    'localAccountWslDistro' in updates ||
    'localWindowsRuntimeDefault' in updates
  )
}

function isSameTarget(current: RuntimeTarget, next: RuntimeTarget): boolean {
  return (
    (current.runtime ?? 'host') === (next.runtime ?? 'host') &&
    (current.wslDistro ?? null) === (next.wslDistro ?? null)
  )
}
