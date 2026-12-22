import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  CLAUDE_RESET_GRANT_ID_REGEX,
  CLAUDE_RESET_REQUEST_ID_REGEX
} from '../../agent-usage/rate-limits/claude-reset-grants'

export const ManagedDataAccountProviderParams = lazyZodSchema(() =>
  z.object({
    provider: z.enum(['opencode'])
  })
)
export const AddDataAccountParams = lazyZodSchema(() =>
  ManagedDataAccountProviderParams.extend({
    sourceDataHome: z.string().min(1),
    label: z.string().trim().min(1).max(120)
  })
)
export const SelectDataAccountParams = lazyZodSchema(() =>
  ManagedDataAccountProviderParams.extend({
    accountId: z.uuid().nullable()
  })
)
export const RemoveDataAccountParams = lazyZodSchema(() =>
  ManagedDataAccountProviderParams.extend({
    accountId: z.uuid()
  })
)

export const SelectAccountParams = lazyZodSchema(() =>
  z.object({
    accountId: z
      .union([z.string().min(1, 'Missing accountId'), z.null()])
      .transform((v) => (v === null ? null : v))
  })
)

export const SelectClaudeAccountParams = lazyZodSchema(() =>
  SelectAccountParams.extend({
    // The web client moves running sessions in its own window; older hosts strip this.
    movesRunningSessions: z.literal(true).optional(),
    // The switching client's own choice for the host's running terminals; older hosts strip this.
    runningSessions: z.enum(['ask', 'restart', 'keep']).optional(),
    // Answers the Ask an earlier switch to this account left open; never switches accounts itself.
    answersAsk: z.literal(true).optional(),
    // Identifies the Ask being answered so an older toast cannot stop a later switch's sessions.
    answersAskId: z.string().min(1).optional()
  })
)

export const RemoveAccountParams = lazyZodSchema(() =>
  z.object({
    accountId: z.string().min(1, 'Missing accountId')
  })
)

// Blank clears the name; the service enforces the length limit with a readable error.
export const RenameAccountParams = lazyZodSchema(() =>
  z.object({
    accountId: z.string().min(1, 'Missing accountId'),
    displayName: z.string().nullable()
  })
)

export const UseClaudeResetGrantParams = lazyZodSchema(() =>
  z
    .object({
      accountId: z.string().min(1).max(512).nullable(),
      grantId: z.string().regex(CLAUDE_RESET_GRANT_ID_REGEX, 'Invalid grantId'),
      requestId: z.string().regex(CLAUDE_RESET_REQUEST_ID_REGEX, 'Invalid requestId')
    })
    .strict()
)

export const AddClaudeFromConfigDirParams = lazyZodSchema(() =>
  z.object({
    configDir: z.string().min(1, 'Missing configDir'),
    runtime: z.enum(['host', 'wsl']).optional(),
    wslDistro: z.string().nullish(),
    previousLegacyCredentialsSha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/, 'Invalid legacy credential digest')
      .nullable()
      .optional()
  })
)

export const ExplicitUsageRefreshProvider = lazyZodSchema(() =>
  z.enum([
    'claude',
    'opencode-go'
  ])
)
export type ExplicitUsageRefreshProvider = z.infer<typeof ExplicitUsageRefreshProvider>

// Account list opts out: forced usage refresh bypasses throttle/Retry-After and costs a serial round trip per account.
export const ListAccountsParams = lazyZodSchema(() =>
  z.object({
    refreshUsage: z.boolean().default(true),
    // Older hosts strip this and skip the refresh, which matches their prior behavior.
    refreshStaleUsage: z.boolean().optional(),
    // Older hosts strip this and fall back to refreshUsage, preserving backwards compatibility.
    refreshProvider: ExplicitUsageRefreshProvider.optional(),
    displayedAccounts: z
      .array(z.enum(['claude']))
      .max(2)
      .optional()
  })
)

export const AccountsUnsubscribeParams = lazyZodSchema(() =>
  z.object({
    subscriptionId: z
      .unknown()
      .transform((value) => (typeof value === 'string' && value.length > 0 ? value : ''))
      .pipe(z.string().min(1, 'Missing subscriptionId'))
  })
)

const claudeSignInTarget = () => ({
  runtime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullish()
})

export const BeginClaudeSignInParams = lazyZodSchema(() =>
  z.object({ accountId: z.string().min(1).optional(), ...claudeSignInTarget() }).strict()
)

export const FinishClaudeSignInParams = lazyZodSchema(() =>
  z.object({ accountId: z.string().min(1), ...claudeSignInTarget() }).strict()
)

export const HostAccountSignInStartParams = lazyZodSchema(() =>
  z.object({
    provider: z.enum(['claude']),
    /** Re-authenticates this saved account instead of adding one; send only to hosts with the reauth capability. */
    accountId: z.string().min(1).max(128).optional()
  })
)

export const HostAccountSignInWaitParams = lazyZodSchema(() =>
  z.object({
    flowId: z.string().min(1).max(64),
    afterRevision: z.number().int().nonnegative().default(0)
  })
)

export const HostAccountSignInFlowParams = lazyZodSchema(() =>
  z.object({ flowId: z.string().min(1).max(64) })
)

export const HostAccountSignInCodeParams = lazyZodSchema(() =>
  HostAccountSignInFlowParams.extend({
    code: z
      .string()
      .trim()
      .min(1, 'Paste the code from the sign-in page.')
      .max(4_096)
      // Why: the code becomes one line on the login's stdin; a newline inside it would answer twice.
      .regex(/^[^\s\p{Cc}]+$/u, 'That code has spaces or line breaks in it. Copy it again.')
  })
)
