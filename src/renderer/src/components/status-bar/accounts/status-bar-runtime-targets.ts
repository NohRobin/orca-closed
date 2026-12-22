import type { RateLimitRuntimeTarget } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { resolveLocalAccountRuntimeTarget } from '../../../../../shared/agent-accounts/local-account-runtime'
import { claudeInactiveUsageId } from '../../../../../shared/agent-accounts/claude/claude-system-default-usage'
import { getRendererAppPlatform } from '../../../app-shell/platform/renderer-app-platform'
import { translate } from '@/i18n/i18n'
import { getHostRuntimeLabel } from '../../../lib/provider-accounts/account-runtime-label'

export type StatusRuntimeTarget = {
  runtime: 'host' | 'wsl'
  wslDistro: string | null
}

export type ClaudeStatusSwitchTarget = {
  usageAccountId?: string
  usableAccountId?: string | null
  runsOnSystemDefault?: boolean
  detail?: string
  id: string | null
  label: string
  active: boolean
  runtimeTarget: StatusRuntimeTarget
  /** Set for an account that must be signed in again (or fixed) before it can be selected. */
  disabled?: boolean
  /** Its folder holds no login yet; the switcher offers Sign in on it. */
  needsSignIn?: boolean
  hint?: string | null
}

/** Inactive-usage key: a saved row reads its usable duplicate; System default reads the host login. */
export function claudeRowUsageId(target: ClaudeStatusSwitchTarget): string | null {
  return target.id ? (target.usageAccountId ?? target.id) : claudeInactiveUsageId(target)
}

export type ClaudeStatusSwitchGroup = {
  key: string
  label: string
  runtimeTarget: StatusRuntimeTarget
  targets: ClaudeStatusSwitchTarget[]
}

export type StatusSwitchGroupOptions = {
  fallbackWslDistro?: string | null
  includeFallbackWsl?: boolean
  hostLabel?: string
}

export function getStatusWslKey(wslDistro: string | null | undefined): string {
  const trimmed = wslDistro?.trim()
  return trimmed ? trimmed : '__default__'
}

export function getStatusRuntimeLabel(
  target: StatusRuntimeTarget,
  hostLabel = getHostRuntimeLabel()
): string {
  if (target.runtime === 'host') {
    return hostLabel
  }
  return target.wslDistro
    ? `WSL ${target.wslDistro}`
    : translate('auto.components.status.bar.runtimeTargets.wslDefault', 'WSL default')
}

export function getStatusRuntimeKey(target: StatusRuntimeTarget): string {
  return target.runtime === 'host' ? 'host' : `wsl:${getStatusWslKey(target.wslDistro)}`
}

export function toStatusRuntimeTarget(
  target: RateLimitRuntimeTarget | undefined
): StatusRuntimeTarget {
  if (target?.runtime === 'wsl') {
    return { runtime: 'wsl', wslDistro: target.wslDistro }
  }
  return { runtime: 'host', wslDistro: null }
}

type RuntimeSettings = Parameters<typeof resolveLocalAccountRuntimeTarget>[0]

export function getStatusBarPreferredWslDistro(
  settings: RuntimeSettings | null | undefined,
  wslDistros: string[],
  platform: NodeJS.Platform = getRendererAppPlatform()
): string | null {
  if (settings) {
    const target = resolveLocalAccountRuntimeTarget(settings, platform)
    if (target.runtime === 'wsl' && target.wslDistro) {
      return target.wslDistro
    }
  }
  return wslDistros.length === 1 ? wslDistros[0] : null
}

export function shouldIncludeSettingsWslRuntime(
  settings: RuntimeSettings | null | undefined
): boolean {
  if (!settings) {
    return false
  }
  // Why: the fallback group must match the concrete runtime used for account polling.
  return resolveLocalAccountRuntimeTarget(settings, getRendererAppPlatform()).runtime === 'wsl'
}
