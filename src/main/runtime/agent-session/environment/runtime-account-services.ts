import type { ClaudeAccountService } from '../../../claude-accounts/service'
import type { RateLimitService } from '../../../rate-limits/service/rate-limit-service'
import type {
  ClaudeRateLimitAccountsState,
  ManagedDataAccountsState
} from '../../../../shared/agent-accounts/managed-account-types'
import type { RateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

export type RuntimeAccountServices = {
  claudeAccounts: ClaudeAccountService
  rateLimits: RateLimitService
}

export type AccountsSnapshot = {
  opencode?: ManagedDataAccountsState
  claude: ClaudeRateLimitAccountsState
  rateLimits: RateLimitState
}
