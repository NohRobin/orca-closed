import { RateLimitServiceResultPolicy } from './service-result-policy'
import { isSystemDefaultClaudeAuth, type OpenCodeGoResolvedConfig } from './service-types'
import type { ClaudeRuntimeAuthPreparation } from '../../claude-accounts/runtime-auth/runtime-auth-types'
import type { NormalizedClaudeAccountSelectionTarget } from '../../claude-accounts/selection/runtime-selection'
import type { ProviderRateLimits } from '../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ApiKeyFileUnreadableError } from '../../credentials/api-key-file-unreadable-error'
import type { CredentialWatchedProvider } from './credential-change-fingerprint'

export abstract class RateLimitServiceFetchTargets extends RateLimitServiceResultPolicy {
  protected watchHostCredential(
    provider: CredentialWatchedProvider,
    runtime: 'host' | 'wsl',
    homeOrConfigDir: string | null | undefined,
    signal?: AbortSignal
  ): Promise<void> {
    return this.credentialChangeWatcher.watchHost(provider, runtime, homeOrConfigDir, signal)
  }

  protected clearAccountObservationState(provider: 'claude'): void {
    this.usageReadingAccounts[provider] = undefined
    this.credentialChangeWatcher.clear(provider)
    if (provider === 'claude') {
      this.lastClaudeAuthSnapshot = null
      this.liveClaudeUsage = null
    }
  }

  protected trackWatchedProviderSettlement(
    provider: CredentialWatchedProvider,
    reading: ProviderRateLimits
  ): void {
    this.trackActiveFailureStreak(provider, reading)
    if (reading.status === 'ok') {
      this.credentialChangeWatcher.clear(provider)
    }
  }

  protected isSameClaudeTarget(
    left: NormalizedClaudeAccountSelectionTarget,
    right: NormalizedClaudeAccountSelectionTarget
  ): boolean {
    return left.runtime === right.runtime && left.wslDistro === right.wslDistro
  }

  protected shouldAllowClaudePtyFallback(
    authPreparation: ClaudeRuntimeAuthPreparation | undefined
  ): boolean {
    // Hidden Windows PTYs are less reliable; keep this supplement disabled.
    if (process.platform === 'win32') {
      return false
    }
    // System Default may read OAuth but must not launch Claude auth/browser flows.
    return !isSystemDefaultClaudeAuth(authPreparation)
  }

  protected shouldAllowClaudeUsagePanelSupplement(): boolean {
    return process.platform !== 'win32'
  }

  protected async resolveOpenCodeGoConfig(): Promise<OpenCodeGoResolvedConfig> {
    const config = this.openCodeGoConfigResolver?.() ?? {
      sessionCookie: '',
      workspaceIdOverride: ''
    }
    try {
      return {
        ...config,
        apiKey: (await this.openCodeGoApiKeyResolver?.()) ?? '',
        apiKeyError: null,
        apiKeyReadSkipped: false
      }
    } catch (error) {
      // Transient key-file failure supplies no verdict; skip this cycle without blaming credentials.
      if (error instanceof ApiKeyFileUnreadableError) {
        return { ...config, apiKey: '', apiKeyError: null, apiKeyReadSkipped: true }
      }
      // Cookie/store fallback remains usable when the saved key cannot decrypt.
      return {
        ...config,
        apiKey: '',
        apiKeyError:
          'OpenCode Go API key could not be decrypted. Re-enter or clear the key in Settings.',
        apiKeyReadSkipped: false
      }
    }
  }
}
